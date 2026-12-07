namespace TSOS {
    // resident = loaded in memory but not started; ready = waiting in the Ready queue; running = on the CPU.
    export type ProcessState = "resident" | "ready" | "running" | "terminated";

    export class ProcessControlBlock {
        public state: ProcessState = "resident";
        public location: string = "Memory";
        public priority: number = 0;
        public PC: number = 0;
        public IR: number = 0;
        public Acc: number = 0;
        public Xreg: number = 0;
        public Yreg: number = 0;
        public Zflag: number = 0;
        // Measured in CPU cycles: turnaround runs from admission to termination,
        // wait is the part of that time spent sitting in the Ready queue.
        public turnaround: number = 0;
        public wait: number = 0;

        constructor(public readonly pid: number,
                    public segment: number,
                    public base: number,
                    public limit: number,
                    public programLength: number) {
        }
    }
}
