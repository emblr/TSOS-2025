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
            // Pad the program with zeros to fill a whole partition.
            const image: number[] = [];
            for (let address = 0; address < this.partitionSize; address++) {
                if (address < program.length) {
                    image.push(program[address]);
                } else {
                    image.push(0);
                }
            }

            let process: ProcessControlBlock;
            const segment = this.findFreePartition();
            if (segment !== -1) {
                process = new ProcessControlBlock(this.nextPid, segment, segment * this.partitionSize,
                    this.partitionSize, program.length);
                this.writePartition(segment, image);
                this.partitions[segment] = process;
            } else {
                // Every partition is taken, so the program waits on the disk until the dispatcher rolls it in.
                process = new ProcessControlBlock(this.nextPid, -1, -1, this.partitionSize, program.length);
                try {
                    this.writeSwapFile(process, image);
                } catch (error) {
                    const reason = error instanceof Error ? error.message : "disk error.";
                    throw new Error("Memory is full, and the program could not be swapped to disk: " + reason);
                }
                process.location = "Disk";
                _Kernel.krnTrace("Swapper: memory is full, so PID " + process.pid + " was loaded to disk.");
            }
            this.nextPid++;
            this.residentList.push(process);
            return process;
        }

        //
        // Swapper: moves whole partitions between memory and hidden swap files on the disk.
        //
        private swapFileName(process: ProcessControlBlock): string {
            return ".swap" + process.pid;
        }

        private writeSwapFile(process: ProcessControlBlock, image: number[]): void {
            // Clear out any file that already has this name (for example, one a user made by hand).
            try {
                _krnDiskDriver.deleteFile(this.swapFileName(process));
            } catch (error) {
                // No old file, which is the normal case.
            }
            _krnDiskDriver.createFile(this.swapFileName(process));
            try {
                _krnDiskDriver.writeBytes(this.swapFileName(process), image);
            } catch (error) {
                // Don't leave an empty swap file behind if the disk filled up.
                _krnDiskDriver.deleteFile(this.swapFileName(process));
                throw error;
            }
        }

        // Called by the dispatcher before running a process. If the process is on the disk, it is rolled in,
        // rolling another process out first when every partition is taken.
        public swapIn(process: ProcessControlBlock): void {
            if (process.location === "Memory") {
                return;
            }
            let segment = this.findFreePartition();
            if (segment === -1) {
                const victim = this.chooseVictim();
                if (victim === null) {
                    throw new Error("No process can be rolled out to make room.");
                }
                segment = victim.segment;
                this.rollOut(victim);
            }
            this.rollIn(process, segment);
        }

        // Roll out the memory process that will wait longest for the CPU: the one nearest the back of the
        // Ready queue, or under priority scheduling the one with the highest priority number.
        // If none of the ready processes are in memory, use one that is loaded but not started.
        private chooseVictim(): ProcessControlBlock | null {
            let victim: ProcessControlBlock | null = null;
            for (let i = _ReadyQueue.getSize() - 1; i >= 0; i--) {
                const waiting: ProcessControlBlock = _ReadyQueue.q[i];
                if (waiting.location === "Memory") {
                    if (_Scheduler.algorithm !== "priority") {
                        return waiting;
                    }
                    if (victim === null || waiting.priority > victim.priority) {
                        victim = waiting;
                    }
                }
            }
            if (victim !== null) {
                return victim;
            }
            for (let i = 0; i < this.partitions.length; i++) {
                const owner = this.partitions[i];
                if (owner !== null && owner.state === "resident") {
                    return owner;
                }
            }
            return null;
        }

        // Roll-out: copy the process's partition to its swap file, then free the partition.
        private rollOut(process: ProcessControlBlock): void {
            const segment = process.segment;
            this.writeSwapFile(process, this.readPartition(segment));
            this.partitions[segment] = null;
            process.location = "Disk";
            process.segment = -1;
            process.base = -1;
            _Kernel.krnTrace("Swapper: rolled out PID " + process.pid + " from partition " + segment + " to disk.");
        }

        // Roll-in: copy the swap file into the partition, update the PCB, and delete the swap file.
        private rollIn(process: ProcessControlBlock, segment: number): void {
            const image = _krnDiskDriver.readBytes(this.swapFileName(process), this.partitionSize);
            this.writePartition(segment, image);
            this.partitions[segment] = process;
            process.location = "Memory";
            process.segment = segment;
            process.base = segment * this.partitionSize;
            _krnDiskDriver.deleteFile(this.swapFileName(process));
            _Kernel.krnTrace("Swapper: rolled in PID " + process.pid + " from disk to partition " + segment + ".");
        }

        // The disk survives a Reset but processes don't, so any swap file found at boot is left over.
        // Deleting them frees the space they hold. Only names made by swapFileName (.swap plus a number) match.
        public removeLeftoverSwapFiles(): void {
            if (!_krnDiskDriver.isFormatted()) {
                return;
            }
            const names = _krnDiskDriver.listFiles();
            for (let i = 0; i < names.length; i++) {
                if (/^\.swap\d+$/.test(names[i])) {
                    _krnDiskDriver.deleteFile(names[i]);
                    _Kernel.krnTrace("Swapper: deleted leftover swap file " + names[i] + ".");
                }
            }
        }

        // A process that ends while on the disk no longer needs its swap file.
        public removeSwapFile(process: ProcessControlBlock): void {
            if (process.location !== "Disk") {
                return;
            }
            try {
                _krnDiskDriver.deleteFile(this.swapFileName(process));
            } catch (error) {
                // The file is already gone (for example, the disk was formatted), so there is nothing to clean up.
            }
        }

        // Every partition copy goes through the base/limit registers, so it can only touch that partition.
        private writePartition(segment: number, image: number[]): void {
            this.accessor.setBounds(segment * this.partitionSize, this.partitionSize);
            for (let address = 0; address < this.partitionSize; address++) {
                this.accessor.write(address, image[address]);
            }
            this.restoreRunningBounds();
        }

        private readPartition(segment: number): number[] {
            const image: number[] = [];
            this.accessor.setBounds(segment * this.partitionSize, this.partitionSize);
            for (let address = 0; address < this.partitionSize; address++) {
                image.push(this.accessor.read(address));
            }
            this.restoreRunningBounds();
            return image;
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
        // Processes waiting on the disk are not in memory, so they are kept.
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
