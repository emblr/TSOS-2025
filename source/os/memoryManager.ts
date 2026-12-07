namespace TSOS {
    export class MemoryManager {
        // The process on the CPU right now. Only the dispatcher changes this.
        public currentProcess: ProcessControlBlock | null = null;
        // Resident list: every process ever loaded, in PID order. Terminated processes stay listed
        // so their final turnaround and wait times remain visible.
        public residentList: ProcessControlBlock[] = [];
        // The process that owns each partition, or null if the partition has never been used.
        private partitions: (ProcessControlBlock | null)[] = [];
        // PIDs only ever increase; they are never reset or reused.
        private nextPid: number = 0;

        constructor(private accessor: MemoryAccessor, private partitionSize: number, partitionCount: number) {
            for (let i = 0; i < partitionCount; i++) {
                this.partitions.push(null);
            }
        }

        // A partition is free if it was never used or its process has terminated.
        private findFreePartition(): number {
            for (let i = 0; i < this.partitions.length; i++) {
                const owner = this.partitions[i];
                if (owner === null || owner.state === "terminated") {
                    return i;
                }
            }
            return -1;
        }

        public load(program: number[]): ProcessControlBlock {
            // Validate everything before touching memory.
            if (program.length === 0) {
                throw new Error("Program input is empty.");
            }
            if (program.length > this.partitionSize) {
                throw new Error("Program exceeds the " + this.partitionSize + "-byte partition size.");
            }
            for (let i = 0; i < program.length; i++) {
                if (!Number.isInteger(program[i]) || program[i] < 0 || program[i] > 0xFF) {
                    throw new Error("Program contains an invalid byte.");
                }
            }
            const segment = this.findFreePartition();
            if (segment === -1) {
                throw new Error("Memory is full. Run or kill a program, or use clearmem.");
            }

            const base = segment * this.partitionSize;
            // Aim the base/limit registers at the new partition so these writes cannot reach any other program.
            this.accessor.setBounds(base, this.partitionSize);
            for (let address = 0; address < this.partitionSize; address++) {
                if (address < program.length) {
                    this.accessor.write(address, program[address]);
                } else {
                    this.accessor.write(address, 0);
                }
            }
            this.restoreRunningBounds();

            const process = new ProcessControlBlock(this.nextPid, segment, base, this.partitionSize, program.length);
            this.nextPid++;
            this.partitions[segment] = process;
            this.residentList.push(process);
            return process;
        }

        // Loading can happen while another program runs, so put the registers back on the running process.
        private restoreRunningBounds(): void {
            if (this.currentProcess !== null) {
                this.accessor.setBounds(this.currentProcess.base, this.currentProcess.limit);
            }
        }

        public getProcess(pid: number): ProcessControlBlock | null {
            for (let i = 0; i < this.residentList.length; i++) {
                if (this.residentList[i].pid === pid) {
                    return this.residentList[i];
                }
            }
            return null;
        }

        // Clears every partition. The shell only allows this when nothing is ready or running,
        // so the only live processes left are resident ones, which no longer exist once memory is wiped.
        public clearMemory(): void {
            this.accessor.clear();
            for (let i = 0; i < this.partitions.length; i++) {
                const owner = this.partitions[i];
                if (owner !== null && owner.state !== "terminated") {
                    owner.state = "terminated";
                }
                this.partitions[i] = null;
            }
        }
    }
}
