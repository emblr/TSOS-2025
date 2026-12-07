"use strict";
/* ------------
   Disk.ts

   The simulated hard drive: tracks x sectors x blocks, each block DISK_BLOCK_SIZE bytes.
   Blocks live in the browser's session storage under the key "track:sector:block", stored as a hex string.
   The disk knows nothing about files; the Disk System Device Driver gives the bytes their meaning.
   ------------ */
var TSOS;
(function (TSOS) {
    class Disk {
        tracks = DISK_TRACKS;
        sectors = DISK_SECTORS;
        blocks = DISK_BLOCKS;
        blockSize = DISK_BLOCK_SIZE;
        static key(track, sector, block) {
            return track + ":" + sector + ":" + block;
        }
        // Returns a copy of one block's bytes. A block that was never written reads as all zeros.
        readBlock(track, sector, block) {
            const bytes = [];
            const stored = sessionStorage.getItem(Disk.key(track, sector, block));
            for (let i = 0; i < this.blockSize; i++) {
                if (stored === null) {
                    bytes.push(0);
                }
                else {
                    bytes.push(parseInt(stored.substring(i * 2, i * 2 + 2), 16));
                }
            }
            return bytes;
        }
        writeBlock(track, sector, block, bytes) {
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
    TSOS.Disk = Disk;
})(TSOS || (TSOS = {}));
//# sourceMappingURL=disk.js.map