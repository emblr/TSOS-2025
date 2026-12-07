/* ------------
   Scheduler.ts

   Round Robin CPU scheduler. It decides WHEN the running process should give up the CPU,
   but never switches processes itself: it raises a CONTEXT_SWITCH_IRQ software interrupt,
   and the dispatcher performs the switch when the kernel handles that interrupt.
   ------------ */

namespace TSOS {
    export class Scheduler {
        public quantum: number = DEFAULT_QUANTUM;
        // CPU cycles the running process has used in its current turn.
        public cyclesUsed: number = 0;
        // True from the moment a switch is requested until the dispatcher handles it,
        // so only one context switch interrupt is ever waiting in the queue.
        public switchPending: boolean = false;

        // Moves a resident process into the Ready queue.
        public admit(process: ProcessControlBlock): void {
            process.state = "ready";
            _ReadyQueue.enqueue(process);
            _Kernel.krnTrace("Scheduler: PID " + process.pid + " added to the Ready queue.");
            // An idle CPU should pick up the new process right away.
            if (_MemoryManager.currentProcess === null) {
                this.requestContextSwitch("CPU is idle");
            }
        }

        public requestContextSwitch(reason: string): void {
            if (this.switchPending) {
                return;
            }
            this.switchPending = true;
            _Kernel.krnTrace("Scheduler: context switch requested (" + reason + ").");
            _KernelInterruptQueue.enqueue(new Interrupt(CONTEXT_SWITCH_IRQ, []));
        }

        // Called by the kernel after every completed CPU instruction cycle.
        public afterCycle(): void {
            const running = _MemoryManager.currentProcess;
            if (running !== null) {
                running.turnaround++;
            }
            // Every process sitting in the Ready queue spent this cycle waiting.
            for (let i = 0; i < _ReadyQueue.getSize(); i++) {
                const waiting: ProcessControlBlock = _ReadyQueue.q[i];
                waiting.turnaround++;
                waiting.wait++;
            }

            if (running === null) {
                return;
            }
            this.cyclesUsed++;
            if (this.cyclesUsed >= this.quantum) {
                if (_ReadyQueue.isEmpty()) {
                    // Nobody is waiting, so the running process simply starts a new quantum.
                    this.cyclesUsed = 0;
                } else {
                    this.requestContextSwitch("quantum of " + this.quantum + " expired for PID " + running.pid);
                }
            }
        }
    }
}
