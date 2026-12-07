/* ----------------------------------
   DeviceDriverDisk.ts

   The Disk System Device Driver (dsDD). The kernel and shell ask it for file operations by name;
   only this driver knows how files are laid out in disk blocks.

   Every block: byte 0 = in use (1) or free (0), bytes 1-3 = track, sector, block of the next block,
   bytes 4-63 = data. A next pointer of 0:0:0 means "no next block" (0:0:0 is the master boot record,
   so no file can ever point to it).
   Track 0 holds the directory (one block per file); tracks 1 and up hold file data.
   A directory block's next pointer is the file's first data block, and its data is the file name
   followed by a 00 byte. File contents end with a 00 byte or at the end of the block chain.
   Failures throw an Error whose message the shell prints.
   ---------------------------------- */

namespace TSOS {

    export class DeviceDriverDisk extends DeviceDriver {
        private readonly HEADER_SIZE: number = 4;
        // Names are capped so the rest of the directory block stays free for file details later.
        private readonly MAX_NAME_LENGTH: number = 30;

        constructor() {
            super();
            this.driverEntry = this.krnDiskDriverEntry;
        }

        public krnDiskDriverEntry() {
            this.status = "loaded";
        }

        //
        // format and format -quick
        //
        public isFormatted(): boolean {
            return _Disk.readBlock(0, 0, 0)[0] === 1;
        }

        // A full format zeroes every byte. A quick format only resets the first four bytes
        // (in use + next pointer) of each directory and data block, so old data is still visible.
        public format(quick: boolean): void {
            for (let t = 0; t < _Disk.tracks; t++) {
                for (let s = 0; s < _Disk.sectors; s++) {
                    for (let b = 0; b < _Disk.blocks; b++) {
                        let bytes = this.emptyBlock();
                        if (quick) {
                            bytes = _Disk.readBlock(t, s, b);
                            for (let i = 0; i < this.HEADER_SIZE; i++) {
                                bytes[i] = 0;
                            }
                        }
                        _Disk.writeBlock(t, s, b, bytes);
                    }
                }
            }
            // Mark the master boot record in use; this is also how the driver knows the disk is formatted.
            const mbr = this.emptyBlock();
            mbr[0] = 1;
            _Disk.writeBlock(0, 0, 0, mbr);
            _Kernel.krnTrace("Disk: " + (quick ? "quick " : "") + "format complete.");
        }

        //
        // File operations
        //
        public createFile(name: string): void {
            this.checkFormatted();
            this.checkName(name);
            if (this.findFile(name) !== null) {
                throw new Error("File " + name + " already exists.");
            }
            const directory = this.findFreeBlock(0, 1);
            if (directory === null) {
                throw new Error("The directory is full.");
            }
            const data = this.findFreeBlock(1, _Disk.tracks);
            if (data === null) {
                throw new Error("The disk is full.");
            }
            // The new file starts with one empty data block.
            this.writeHeader(data, 1, [0, 0, 0], this.emptyData());
            this.writeHeader(directory, 1, data, this.nameToData(name));
            _Kernel.krnTrace("Disk: created " + name + " at " + this.keyOf(directory) + ".");
        }

        public writeFile(name: string, text: string): void {
            // Convert to bytes and add the 00 terminator that marks the end of the text.
            const bytes: number[] = [];
            for (let i = 0; i < text.length; i++) {
                const code = text.charCodeAt(i);
                if (code > 0xFF) {
                    throw new Error("Data can only contain standard keyboard characters.");
                }
                bytes.push(code);
            }
            bytes.push(0);
            this.writeData(name, bytes);
        }

        // Raw bytes with no terminator, so 00 bytes are kept. The swapper uses this for whole partitions.
        public writeBytes(name: string, bytes: number[]): void {
            this.writeData(name, bytes);
        }

        // Reads the first count bytes of a file exactly as stored (the counterpart of writeBytes).
        public readBytes(name: string, count: number): number[] {
            this.checkFormatted();
            const directory = this.findFile(name);
            if (directory === null) {
                throw new Error("File " + name + " does not exist.");
            }
            const result: number[] = [];
            const chain = this.chainOf(this.nextOf(directory));
            for (let i = 0; i < chain.length && result.length < count; i++) {
                const bytes = this.readAt(chain[i]);
                for (let j = this.HEADER_SIZE; j < bytes.length && result.length < count; j++) {
                    result.push(bytes[j]);
                }
            }
            if (result.length < count) {
                throw new Error("File " + name + " is shorter than expected.");
            }
            return result;
        }

        // Stores bytes in the file's block chain, reusing its blocks and claiming more as needed.
        private writeData(name: string, bytes: number[]): void {
            this.checkFormatted();
            const directory = this.findFile(name);
            if (directory === null) {
                throw new Error("File " + name + " does not exist.");
            }
            const dataSize = _Disk.blockSize - this.HEADER_SIZE;
            const needed = Math.ceil(bytes.length / dataSize);

            // Check for space before changing anything: the file's current blocks will be reused.
            const first = this.nextOf(directory);
            const chain = this.chainOf(first);
            if (needed > chain.length + this.countFreeDataBlocks()) {
                throw new Error("Not enough free disk space to write " + name + ".");
            }
            // Free everything after the first block, then rebuild the chain block by block.
            for (let i = 1; i < chain.length; i++) {
                this.setInUse(chain[i], 0);
            }
            let current = first;
            for (let start = 0; start < bytes.length; start += dataSize) {
                let next = [0, 0, 0];
                if (start + dataSize < bytes.length) {
                    const found = this.findFreeBlock(1, _Disk.tracks);
                    if (found === null) {
                        throw new Error("The disk is full.");   // Not expected after the space check above.
                    }
                    next = found;
                    // Claim it now so the next search can't hand out the same block.
                    this.writeHeader(next, 1, [0, 0, 0], this.emptyData());
                }
                const chunk = this.emptyData();
                for (let i = 0; i < dataSize && start + i < bytes.length; i++) {
                    chunk[i] = bytes[start + i];
                }
                this.writeHeader(current, 1, next, chunk);
                current = next;
            }
            _Kernel.krnTrace("Disk: wrote " + bytes.length + " bytes to " + name + " in " + needed + " block(s).");
        }

        public readFile(name: string): string {
            this.checkFormatted();
            const directory = this.findFile(name);
            if (directory === null) {
                throw new Error("File " + name + " does not exist.");
            }
            let text = "";
            const chain = this.chainOf(this.nextOf(directory));
            for (let i = 0; i < chain.length; i++) {
                const bytes = this.readAt(chain[i]);
                for (let j = this.HEADER_SIZE; j < bytes.length; j++) {
                    if (bytes[j] === 0) {
                        return text;
                    }
                    text += String.fromCharCode(bytes[j]);
                }
            }
            return text;
        }

        // Deleting only clears the in-use flags. The names, data, and pointers stay on the disk.
        public deleteFile(name: string): void {
            this.checkFormatted();
            const directory = this.findFile(name);
            if (directory === null) {
                throw new Error("File " + name + " does not exist.");
            }
            const chain = this.chainOf(this.nextOf(directory));
            for (let i = 0; i < chain.length; i++) {
                this.setInUse(chain[i], 0);
            }
            this.setInUse(directory, 0);
            _Kernel.krnTrace("Disk: deleted " + name + ".");
        }

        public copyFile(source: string, destination: string): void {
            const text = this.readFile(source);
            this.createFile(destination);
            try {
                this.writeFile(destination, text);
            } catch (error) {
                // Don't leave a half-made copy behind if the disk ran out of room.
                this.deleteFile(destination);
                throw error;
            }
        }

        // Only the directory block changes; the data blocks don't store the name.
        public renameFile(oldName: string, newName: string): void {
            this.checkFormatted();
            this.checkName(newName);
            const directory = this.findFile(oldName);
            if (directory === null) {
                throw new Error("File " + oldName + " does not exist.");
            }
            if (this.findFile(newName) !== null) {
                throw new Error("File " + newName + " already exists.");
            }
            this.writeHeader(directory, 1, this.nextOf(directory), this.nameToData(newName));
            _Kernel.krnTrace("Disk: renamed " + oldName + " to " + newName + ".");
        }

        // Every file name in directory order, hidden ones included. The shell decides what to show.
        public listFiles(): string[] {
            this.checkFormatted();
            const names: string[] = [];
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;   // master boot record
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 1) {
                        names.push(this.dataToName(bytes));
                    }
                }
            }
            return names;
        }

        //
        // Helpers. Block addresses are passed around as [track, sector, block].
        //
        private checkFormatted(): void {
            if (!this.isFormatted()) {
                throw new Error("The disk is not formatted. Use format first.");
            }
        }

        private checkName(name: string): void {
            if (name.length === 0 || name.length > this.MAX_NAME_LENGTH) {
                throw new Error("File names must be 1 to " + this.MAX_NAME_LENGTH + " characters.");
            }
            for (let i = 0; i < name.length; i++) {
                if (name.charCodeAt(i) > 0xFF) {
                    throw new Error("File names can only contain standard keyboard characters.");
                }
            }
        }

        private emptyBlock(): number[] {
            const bytes: number[] = [];
            for (let i = 0; i < _Disk.blockSize; i++) {
                bytes.push(0);
            }
            return bytes;
        }

        private emptyData(): number[] {
            const bytes: number[] = [];
            for (let i = this.HEADER_SIZE; i < _Disk.blockSize; i++) {
                bytes.push(0);
            }
            return bytes;
        }

        private keyOf(address: number[]): string {
            return Disk.key(address[0], address[1], address[2]);
        }

        private readAt(address: number[]): number[] {
            return _Disk.readBlock(address[0], address[1], address[2]);
        }

        private nextOf(address: number[]): number[] {
            const bytes = this.readAt(address);
            return [bytes[1], bytes[2], bytes[3]];
        }

        private writeHeader(address: number[], inUse: number, next: number[], data: number[]): void {
            const bytes = [inUse, next[0], next[1], next[2]];
            for (let i = 0; i < data.length; i++) {
                bytes.push(data[i]);
            }
            _Disk.writeBlock(address[0], address[1], address[2], bytes);
        }

        private setInUse(address: number[], inUse: number): void {
            const bytes = this.readAt(address);
            bytes[0] = inUse;
            _Disk.writeBlock(address[0], address[1], address[2], bytes);
        }

        // Follows next pointers from the first block and returns every block in the file.
        private chainOf(first: number[]): number[][] {
            const chain: number[][] = [];
            let current = first;
            // Stop at 0:0:0 (end of file); the length check guards against a corrupted loop.
            while (!(current[0] === 0 && current[1] === 0 && current[2] === 0) &&
                   chain.length < _Disk.tracks * _Disk.sectors * _Disk.blocks) {
                chain.push(current);
                current = this.nextOf(current);
            }
            return chain;
        }

        // First free block in tracks [firstTrack, endTrack), skipping the master boot record.
        private findFreeBlock(firstTrack: number, endTrack: number): number[] | null {
            for (let t = firstTrack; t < endTrack; t++) {
                for (let s = 0; s < _Disk.sectors; s++) {
                    for (let b = 0; b < _Disk.blocks; b++) {
                        if (t === 0 && s === 0 && b === 0) {
                            continue;
                        }
                        if (_Disk.readBlock(t, s, b)[0] === 0) {
                            return [t, s, b];
                        }
                    }
                }
            }
            return null;
        }

        private countFreeDataBlocks(): number {
            let count = 0;
            for (let t = 1; t < _Disk.tracks; t++) {
                for (let s = 0; s < _Disk.sectors; s++) {
                    for (let b = 0; b < _Disk.blocks; b++) {
                        if (_Disk.readBlock(t, s, b)[0] === 0) {
                            count++;
                        }
                    }
                }
            }
            return count;
        }

        // Directory block address of an in-use file with this name, or null.
        private findFile(name: string): number[] | null {
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 1 && this.dataToName(bytes) === name) {
                        return [0, s, b];
                    }
                }
            }
            return null;
        }

        private nameToData(name: string): number[] {
            const data = this.emptyData();
            for (let i = 0; i < name.length; i++) {
                data[i] = name.charCodeAt(i);
            }
            return data;
        }

        private dataToName(bytes: number[]): string {
            let name = "";
            for (let i = this.HEADER_SIZE; i < bytes.length && bytes[i] !== 0; i++) {
                name += String.fromCharCode(bytes[i]);
            }
            return name;
        }
    }
}
