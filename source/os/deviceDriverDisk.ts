/* ----------------------------------
   DeviceDriverDisk.ts

   The Disk System Device Driver (dsDD). The kernel and shell ask it for file operations by name;
   only this driver knows how files are laid out in disk blocks.

   Every block: byte 0 = in use (1) or free (0), bytes 1-3 = track, sector, block of the next block,
   bytes 4-63 = data. A next pointer of 0:0:0 means "no next block" (0:0:0 is the master boot record,
   so no file can ever point to it).
   Track 0 holds the directory (one block per file); tracks 1 and up hold file data.
   A directory block's next pointer is the file's first data block. Its bytes 4-34 hold the file name
   followed by a 00 byte, bytes 35-40 the create date (month, day, year high, year low, hour, minute),
   and bytes 41-42 the file size in bytes (high, low).
   File contents end with a 00 byte or at the end of the block chain.
   Failures throw an Error whose message the shell prints.
   ---------------------------------- */

namespace TSOS {

    export class DeviceDriverDisk extends DeviceDriver {
        private readonly HEADER_SIZE: number = 4;
        // Names are capped so the rest of the directory block stays free for file details later.
        private readonly MAX_NAME_LENGTH: number = 30;
        // Where the create date and size start inside a directory block (see the layout above).
        private readonly DATE_INDEX: number = 35;
        private readonly SIZE_INDEX: number = 41;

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
            // The new file starts with one empty data block and a size of 0.
            this.writeHeader(data, 1, [0, 0, 0], this.emptyData());
            const now = new Date();
            const entry = this.nameToData(name);
            const date = this.DATE_INDEX - this.HEADER_SIZE;
            entry[date] = now.getMonth() + 1;
            entry[date + 1] = now.getDate();
            entry[date + 2] = Math.floor(now.getFullYear() / 256);
            entry[date + 3] = now.getFullYear() % 256;
            entry[date + 4] = now.getHours();
            entry[date + 5] = now.getMinutes();
            this.writeHeader(directory, 1, data, entry);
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
            // The size is the text itself, not counting the terminator.
            this.writeData(name, bytes, text.length);
        }

        // Raw bytes with no terminator, so 00 bytes are kept. The swapper uses this for whole partitions.
        public writeBytes(name: string, bytes: number[]): void {
            this.writeData(name, bytes, bytes.length);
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

        // Stores bytes in the file's block chain, reusing its blocks and claiming more as needed,
        // then records the file's size in its directory block.
        private writeData(name: string, bytes: number[], size: number): void {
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
            // Every name linked to this data gets the new size.
            const names = this.namesUsing(first);
            for (let i = 0; i < names.length; i++) {
                this.setSize(names[i], size);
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
        // If another name is linked to the same data, only this name is removed and the data stays.
        public deleteFile(name: string): void {
            this.checkFormatted();
            const directory = this.findFile(name);
            if (directory === null) {
                throw new Error("File " + name + " does not exist.");
            }
            const first = this.nextOf(directory);
            this.setInUse(directory, 0);
            if (this.namesUsing(first).length > 0) {
                _Kernel.krnTrace("Disk: deleted the name " + name + "; its data is still linked to another name.");
                return;
            }
            const chain = this.chainOf(first);
            for (let i = 0; i < chain.length; i++) {
                this.setInUse(chain[i], 0);
            }
            _Kernel.krnTrace("Disk: deleted " + name + ".");
        }

        // A link is a second directory entry pointing to the same first data block, so both names
        // share one copy of the data: a write through either name is seen through the other.
        // The data is freed only when the last linked name is deleted.
        public linkFile(existing: string, newName: string): void {
            this.checkFormatted();
            this.checkName(newName);
            const directory = this.findFile(existing);
            if (directory === null) {
                throw new Error("File " + existing + " does not exist.");
            }
            if (this.findFile(newName) !== null) {
                throw new Error("File " + newName + " already exists.");
            }
            const entry = this.findFreeBlock(0, 1);
            if (entry === null) {
                throw new Error("The directory is full.");
            }
            // Copy the existing entry (pointer, date, and size), then give it the new name.
            const bytes = this.readAt(directory);
            this.putName(bytes, newName);
            _Disk.writeBlock(entry[0], entry[1], entry[2], bytes);
            _Kernel.krnTrace("Disk: linked " + newName + " to " + existing + ".");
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
            // Replace only the name bytes so the create date and size are kept.
            const bytes = this.readAt(directory);
            this.putName(bytes, newName);
            _Disk.writeBlock(directory[0], directory[1], directory[2], bytes);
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
        // chkdsk
        //
        // Frees data blocks that are marked in use but that no file's chain reaches (for example, blocks
        // left behind if a write stopped partway). Returns how many blocks were freed.
        public reclaimOrphans(): number {
            this.checkFormatted();
            // Mark every block reachable from an in-use directory entry.
            const reachable: string[] = [];
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 1) {
                        const chain = this.chainOf([bytes[1], bytes[2], bytes[3]]);
                        for (let i = 0; i < chain.length; i++) {
                            reachable.push(this.keyOf(chain[i]));
                        }
                    }
                }
            }
            let freed = 0;
            for (let t = 1; t < _Disk.tracks; t++) {
                for (let s = 0; s < _Disk.sectors; s++) {
                    for (let b = 0; b < _Disk.blocks; b++) {
                        if (_Disk.readBlock(t, s, b)[0] === 1 && reachable.indexOf(Disk.key(t, s, b)) === -1) {
                            this.setInUse([t, s, b], 0);
                            _Kernel.krnTrace("Disk: chkdsk reclaimed orphaned block " + Disk.key(t, s, b) + ".");
                            freed++;
                        }
                    }
                }
            }
            return freed;
        }

        // Brings back deleted files. Deleting only clears in-use flags, so a deleted directory entry still
        // has its name and its pointer to the first data block. It can come back if no current file has
        // its name and none of its blocks were reused by another file. Returns one message per entry.
        public recoverFiles(): string[] {
            this.checkFormatted();
            const messages: string[] = [];
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;   // master boot record
                    }
                    const directory = [0, s, b];
                    const bytes = this.readAt(directory);
                    const name = this.dataToName(bytes);
                    const first = [bytes[1], bytes[2], bytes[3]];
                    // Skip files in use, blocks never used, and entries whose pointer a quick format cleared.
                    if (bytes[0] === 1 || name === "" || (first[0] === 0 && first[1] === 0 && first[2] === 0)) {
                        continue;
                    }
                    // Swap files belong to processes that have already ended, so they are not brought back.
                    if (name.indexOf(".swap") === 0) {
                        continue;
                    }
                    if (this.findFile(name) !== null) {
                        messages.push("Could not recover " + name + ": a file with that name exists.");
                        continue;
                    }
                    // A deleted link whose data still belongs to another name comes back as a link again.
                    const others = this.namesUsing(first);
                    if (others.length > 0) {
                        const size = this.readAt(others[0]);
                        bytes[0] = 1;
                        bytes[this.SIZE_INDEX] = size[this.SIZE_INDEX];
                        bytes[this.SIZE_INDEX + 1] = size[this.SIZE_INDEX + 1];
                        _Disk.writeBlock(0, s, b, bytes);
                        messages.push("Recovered " + name + " (linked to " + this.dataToName(size) + ").");
                        continue;
                    }
                    const chain = this.chainOf(first);
                    let reused = false;
                    for (let i = 0; i < chain.length; i++) {
                        if (chain[i][0] === 0 || this.readAt(chain[i])[0] === 1) {
                            reused = true;
                        }
                    }
                    if (reused) {
                        // It can never come back, so clear the entry instead of reporting it every time.
                        _Disk.writeBlock(0, s, b, this.emptyBlock());
                        messages.push("Could not recover " + name + ": its data blocks were reused.");
                        continue;
                    }
                    for (let i = 0; i < chain.length; i++) {
                        this.setInUse(chain[i], 1);
                    }
                    this.setInUse(directory, 1);
                    messages.push("Recovered " + name + ".");
                }
            }
            _Kernel.krnTrace("Disk: chkdsk checked for deleted files.");
            return messages;
        }

        //
        // defrag
        //
        // Rewrites the data blocks so each file's blocks sit next to each other, starting at 1:0:0.
        // Every file is read into memory first, then the data tracks are cleared and the files are
        // written back one after another. Linked names share one copy and all point to its new spot.
        // Leftover data from deleted files is cleared, so chkdsk can't recover them afterwards.
        // Returns how many data blocks are in use after defragmenting.
        public defragment(): number {
            this.checkFormatted();
            const firsts: string[] = [];           // first block of each distinct file, as "t:s:b"
            const names: number[][][] = [];        // directory blocks that point to each file
            const contents: number[][][] = [];     // the 60 data bytes of each block, per file
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;   // master boot record
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 0) {
                        // A deleted entry would point at blocks that are about to move, so clear it.
                        _Disk.writeBlock(0, s, b, this.emptyBlock());
                        continue;
                    }
                    const first = [bytes[1], bytes[2], bytes[3]];
                    const index = firsts.indexOf(this.keyOf(first));
                    if (index !== -1) {
                        names[index].push([0, s, b]);   // another name linked to a file already read
                        continue;
                    }
                    firsts.push(this.keyOf(first));
                    names.push([[0, s, b]]);
                    const chunks: number[][] = [];
                    const chain = this.chainOf(first);
                    for (let i = 0; i < chain.length; i++) {
                        chunks.push(this.readAt(chain[i]).slice(this.HEADER_SIZE));
                    }
                    contents.push(chunks);
                }
            }

            for (let t = 1; t < _Disk.tracks; t++) {
                for (let s = 0; s < _Disk.sectors; s++) {
                    for (let b = 0; b < _Disk.blocks; b++) {
                        _Disk.writeBlock(t, s, b, this.emptyBlock());
                    }
                }
            }

            let position = 0;   // blocks written so far; block number position goes to dataAddress(position)
            for (let f = 0; f < contents.length; f++) {
                const start = this.dataAddress(position);
                for (let i = 0; i < contents[f].length; i++) {
                    let next = [0, 0, 0];
                    if (i < contents[f].length - 1) {
                        next = this.dataAddress(position + 1);
                    }
                    this.writeHeader(this.dataAddress(position), 1, next, contents[f][i]);
                    position++;
                }
                // Point every name for this file at its new first block.
                for (let n = 0; n < names[f].length; n++) {
                    const entry = this.readAt(names[f][n]);
                    entry[1] = start[0];
                    entry[2] = start[1];
                    entry[3] = start[2];
                    _Disk.writeBlock(names[f][n][0], names[f][n][1], names[f][n][2], entry);
                }
            }
            _Kernel.krnTrace("Disk: defragmented " + contents.length + " file(s) into " + position + " block(s).");
            return position;
        }

        // The data block at a position counted from 1:0:0 (0 = 1:0:0, 1 = 1:0:1, 8 = 1:1:0, ...).
        private dataAddress(position: number): number[] {
            const perTrack = _Disk.sectors * _Disk.blocks;
            return [1 + Math.floor(position / perTrack), Math.floor(position / _Disk.blocks) % _Disk.sectors,
                position % _Disk.blocks];
        }

        // One line per file for ls -a, hidden files included: name, size, and create date.
        public listDetails(): string[] {
            this.checkFormatted();
            const lines: string[] = [];
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;   // master boot record
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 1) {
                        const size = bytes[this.SIZE_INDEX] * 256 + bytes[this.SIZE_INDEX + 1];
                        lines.push(this.dataToName(bytes) + "  " + size + " bytes  created " + this.dateText(bytes));
                    }
                }
            }
            return lines;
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

        // Overwrites the name bytes (and its 00 terminator) of a directory block, leaving the rest alone.
        private putName(bytes: number[], name: string): void {
            const data = this.nameToData(name);
            for (let i = 0; i <= this.MAX_NAME_LENGTH; i++) {
                bytes[this.HEADER_SIZE + i] = data[i];
            }
        }

        // Directory blocks of every in-use file whose data starts at this block (more than one when linked).
        private namesUsing(first: number[]): number[][] {
            const names: number[][] = [];
            for (let s = 0; s < _Disk.sectors; s++) {
                for (let b = 0; b < _Disk.blocks; b++) {
                    if (s === 0 && b === 0) {
                        continue;
                    }
                    const bytes = _Disk.readBlock(0, s, b);
                    if (bytes[0] === 1 && bytes[1] === first[0] && bytes[2] === first[1] && bytes[3] === first[2]) {
                        names.push([0, s, b]);
                    }
                }
            }
            return names;
        }

        // Formats a directory block's create date as MM/DD/YYYY HH:MM.
        private dateText(bytes: number[]): string {
            const d = this.DATE_INDEX;
            const year = bytes[d + 2] * 256 + bytes[d + 3];
            return this.twoDigits(bytes[d]) + "/" + this.twoDigits(bytes[d + 1]) + "/" + year + " " +
                this.twoDigits(bytes[d + 4]) + ":" + this.twoDigits(bytes[d + 5]);
        }

        private twoDigits(value: number): string {
            return value < 10 ? "0" + value : String(value);
        }

        private setSize(directory: number[], size: number): void {
            const bytes = this.readAt(directory);
            bytes[this.SIZE_INDEX] = Math.floor(size / 256);
            bytes[this.SIZE_INDEX + 1] = size % 256;
            _Disk.writeBlock(directory[0], directory[1], directory[2], bytes);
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
