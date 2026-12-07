namespace TSOS {
    // resident = loaded in memory but not started; ready = waiting in the Ready queue; running = on the CPU.
    export type ProcessState = "resident" | "ready" | "running" | "terminated";

    export class ProcessControlBlock {
        public state: ProcessState = "resident";
        public PC: number = 0;
        public IR: number = 0;
        public Acc: number = 0;
        public Xreg: number = 0;
        public Yreg: number = 0;
        public Zflag: number = 0;

        constructor(public readonly pid: number,
                    public segment: number,
                    public base: number,
                    public limit: number) {
        }
    }
}
