/* ------------
   Disk.ts

   The simulated hard drive: tracks x sectors x blocks, each block DISK_BLOCK_SIZE bytes.
   Blocks live in the browser's session storage under the key "track:sector:block", stored as a hex string.
   The disk knows nothing about files; the Disk System Device Driver gives the bytes their meaning.
   ------------ */

namespace TSOS {
    export class Disk {
        public readonly tracks: number = DISK_TRACKS;
        public readonly sectors: number = DISK_SECTORS;
        public readonly blocks: number = DISK_BLOCKS;
        public readonly blockSize: number = DISK_BLOCK_SIZE;

        public static key(track: number, sector: number, block: number): string {
            return track + ":" + sector + ":" + block;
        }

        // Returns a copy of one block's bytes. A block that was never written reads as all zeros.
        public readBlock(track: number, sector: number, block: number): number[] {
            const bytes: number[] = [];
            const stored = sessionStorage.getItem(Disk.key(track, sector, block));
            for (let i = 0; i < this.blockSize; i++) {
                if (stored === null) {
                    bytes.push(0);
                } else {
                    bytes.push(parseInt(stored.substring(i * 2, i * 2 + 2), 16));
                }
            }
            return bytes;
        }

        public writeBlock(track: number, sector: number, block: number, bytes: number[]): void {
            if (bytes.length !== this.blockSize) {
                throw new RangeError("A disk block must be exactly " + this.blockSize + " bytes.");
            }
            let stored = "";
            for (let i = 0; i < bytes.length; i++) {
                stored += bytes[i].toString(16).toUpperCase().padStart(2, "0");
            }
            sessionStorage.setItem(Disk.key(track, sector, block), stored);
        }
    }
}
