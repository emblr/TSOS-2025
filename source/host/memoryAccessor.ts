/* Host-side memory access, adapted from tsiraM's MMU without its CPU dependency. */
namespace TSOS {
    export class MemoryAccessor {
        // Base and limit registers. They describe the partition of the process being accessed,
        // so every address a program uses (00-FF) is relative to the start of its own partition.
        private base: number = 0;
        private limit: number = PARTITION_SIZE;

        constructor(private memory: Memory) {
        }

        public setBounds(base: number, limit: number): void {
            this.base = base;
            this.limit = limit;
        }

        // Translates a logical address into a physical one. Anything outside the partition is an
        // access violation, which is how one program is kept from reading or writing another's memory.
        private toPhysical(address: number): number {
            if (!Number.isInteger(address) || address < 0 || address >= this.limit) {
                throw new RangeError("Memory access violation at address " + address.toString(16).toUpperCase() + ".");
            }
            return this.base + address;
        }

        public read(address: number): number {
            this.memory.setMAR(this.toPhysical(address));
            this.memory.read();
            return this.memory.getMDR();
        }

        public write(address: number, value: number): void {
            this.memory.setMAR(this.toPhysical(address));
            this.memory.setMDR(value);
            this.memory.write();
        }

        // Wipes all of physical memory, every partition.
        public clear(): void {
            this.memory.init();
        }
    }
}
