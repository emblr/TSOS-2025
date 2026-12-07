namespace TSOS {
    export class Diagnostics {
        private static memoryCells: HTMLTableCellElement[] = [];
        private static cpuCells: HTMLTableCellElement[] = [];
        private static schedulerCells: HTMLTableCellElement[] = [];
        // One row of cells per disk block, in track:sector:block order.
        private static diskRows: HTMLTableCellElement[][] = [];

        private static hex(value: number, width: number = 2): string {
            return value.toString(16).toUpperCase().padStart(width, "0");
        }

        private static row(body: HTMLElement, values: string[]): HTMLTableCellElement[] {
            const row = document.createElement("tr");
            const cells = values.map(value => {
                const cell = document.createElement("td");
                cell.textContent = value;
                row.appendChild(cell);
                return cell;
            });
            body.appendChild(row);
            return cells;
        }

        public static init(): void {
            const memoryBody = document.getElementById("memoryState");
            const cpuBody = document.getElementById("cpuState");
            const schedulerBody = document.getElementById("schedulerState");
            const processBody = document.getElementById("processState");
            if (!memoryBody || !cpuBody || !schedulerBody || !processBody) {
                return;
            }
            memoryBody.replaceChildren();
            cpuBody.replaceChildren();
            schedulerBody.replaceChildren();
            processBody.replaceChildren();
            this.memoryCells = [];
            // 8 bytes per row, so rows are labeled 0x000, 0x008, 0x010, ...
            for (let address = 0; address < PARTITION_SIZE * PARTITION_COUNT; address += 8) {
                const cells = this.row(memoryBody, Array(8).fill("--"));
                const label = document.createElement("th");
                label.scope = "row";
                label.textContent = "0x" + this.hex(address, 3);
                cells[0].parentElement!.prepend(label);
                cells.forEach((cell, column) => {
                    cell.title = "Address 0x" + this.hex(address + column, 3);
                });
                this.memoryCells.push(...cells);
            }
            this.cpuCells = this.row(cpuBody, Array(7).fill("--"));
            // The scheduler panel is narrow, so each value gets its own labeled row.
            this.schedulerCells = [];
            const labels = ["Algorithm", "Running", "Ready queue", "Resident list", "Quantum"];
            for (let i = 0; i < labels.length; i++) {
                const cells = this.row(schedulerBody, ["--"]);
                const label = document.createElement("th");
                label.scope = "row";
                label.textContent = labels[i];
                cells[0].parentElement!.prepend(label);
                this.schedulerCells.push(cells[0]);
            }
            this.showNoProcesses(processBody);
            this.initDisk();
        }

        // Disk viewer: T:S:B, in use, next pointer, and the 60 data bytes in hex for every block.
        private static initDisk(): void {
            const diskBody = document.getElementById("diskState");
            if (!diskBody) {
                return;
            }
            diskBody.replaceChildren();
            this.diskRows = [];
            for (let t = 0; t < DISK_TRACKS; t++) {
                for (let s = 0; s < DISK_SECTORS; s++) {
                    for (let b = 0; b < DISK_BLOCKS; b++) {
                        this.diskRows.push(this.row(diskBody, [t + ":" + s + ":" + b, "--", "--", "--"]));
                    }
                }
            }
        }

        private static updateDisk(): void {
            let index = 0;
            for (let t = 0; t < DISK_TRACKS; t++) {
                for (let s = 0; s < DISK_SECTORS; s++) {
                    for (let b = 0; b < DISK_BLOCKS; b++) {
                        const bytes = _Disk.readBlock(t, s, b);
                        // Bytes are space-separated so the data can wrap inside the narrower panel.
                        let data = "";
                        for (let i = 4; i < bytes.length; i++) {
                            if (i > 4) {
                                data += " ";
                            }
                            data += this.hex(bytes[i]);
                        }
                        const cells = this.diskRows[index];
                        this.updateRow(cells, [t + ":" + s + ":" + b, String(bytes[0]),
                            bytes[1] + ":" + bytes[2] + ":" + bytes[3], data]);
                        // Gray out free blocks so the ones in use stand out.
                        cells[0].parentElement!.classList.toggle("disk-free", bytes[0] === 0);
                        index++;
                    }
                }
            }
        }

        private static updateRow(cells: HTMLTableCellElement[], values: string[]): void {
            cells.forEach((cell, index) => {
                if (cell.textContent !== values[index]) {
                    cell.textContent = values[index];
                }
            });
        }

        private static showNoProcesses(processBody: HTMLElement): void {
            const cells = this.row(processBody, ["No processes loaded"]);
            cells[0].colSpan = 16;
        }

        public static update(): void {
            Control.hostUpdateStepControls();
            if (!_Memory || !_CPU || !_MemoryManager) {
                return;
            }
            const running = _MemoryManager.currentProcess;
            // The CPU's PC is relative to the running partition, so add its base to find the physical cell.
            let pcAddress = -1;
            if (running !== null) {
                pcAddress = running.base + _CPU.PC;
            }
            const bytes = _Memory.snapshot();
            this.memoryCells.forEach((cell, address) => {
                const value = this.hex(bytes[address]);
                const changed = cell.textContent !== "--" && cell.textContent !== value;
                cell.classList.toggle("memory-changed", changed);
                cell.classList.toggle("memory-pc", _CPU.isExecuting && address === pcAddress);
                if (cell.textContent !== value) {
                    cell.textContent = value;
                }
            });
            this.updateRow(this.cpuCells, [this.hex(_CPU.PC), this.hex(_CPU.IR), this.hex(_CPU.Acc),
                this.hex(_CPU.Xreg), this.hex(_CPU.Yreg), String(_CPU.Zflag),
                _CPU.isExecuting ? (_Kernel.singleStep ? "Waiting for step" : "Running") : "Idle"]);
            this.updateScheduler(running);
            this.updateProcesses(running);
            if (_Disk && this.diskRows.length > 0) {
                this.updateDisk();
            }
        }

        // Marks processes that are swapped out, so the queues show where each process is.
        private static diskMark(process: ProcessControlBlock): string {
            if (process.location === "Disk") {
                return " (disk)";
            }
            return "";
        }

        // Algorithm, running process, Ready queue order, processes still resident (loaded but not started), and the quantum.
        private static updateScheduler(running: ProcessControlBlock | null): void {
            let readyText = "";
            for (let i = 0; i < _ReadyQueue.getSize(); i++) {
                if (i > 0) {
                    readyText += ", ";
                }
                readyText += "PID " + _ReadyQueue.q[i].pid + this.diskMark(_ReadyQueue.q[i]);
            }
            let residentText = "";
            for (let i = 0; i < _MemoryManager.residentList.length; i++) {
                const process = _MemoryManager.residentList[i];
                if (process.state === "resident") {
                    if (residentText !== "") {
                        residentText += ", ";
                    }
                    residentText += "PID " + process.pid + this.diskMark(process);
                }
            }
            this.updateRow(this.schedulerCells, [
                _Scheduler.algorithmName(),
                running !== null ? "PID " + running.pid : "None",
                readyText !== "" ? readyText : "Empty",
                residentText !== "" ? residentText : "Empty",
                String(_Scheduler.quantum)]);
        }

        // Process queue: one row per process, rebuilt every clock tick so it is always current.
        private static updateProcesses(running: ProcessControlBlock | null): void {
            const processBody = document.getElementById("processState");
            if (!processBody) {
                return;
            }
            processBody.replaceChildren();
            if (_MemoryManager.residentList.length === 0) {
                this.showNoProcesses(processBody);
                return;
            }
            for (let i = 0; i < _MemoryManager.residentList.length; i++) {
                const process = _MemoryManager.residentList[i];
                let quantumText = "--";
                // The quantum only counts under Round Robin.
                if (process === running && _Scheduler.algorithm === "rr") {
                    quantumText = _Scheduler.cyclesUsed + "/" + _Scheduler.quantum;
                }
                // A process on the disk has no partition, so it has no segment or base.
                let segmentText = String(process.segment);
                let baseText = this.hex(process.base, 4);
                if (process.location === "Disk") {
                    segmentText = "--";
                    baseText = "--";
                }
                this.row(processBody, [String(process.pid), process.state, process.location, segmentText,
                    baseText, this.hex(process.limit, 4), String(process.priority),
                    this.hex(process.PC), this.hex(process.IR), this.hex(process.Acc), this.hex(process.Xreg),
                    this.hex(process.Yreg), String(process.Zflag), quantumText,
                    String(process.turnaround), String(process.wait)]);
            }
        }
    }
}
