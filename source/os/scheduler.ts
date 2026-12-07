/* ------------
   Scheduler.ts

   CPU scheduler: Round Robin (the default), First Come First Served, or non-preemptive priority.
   It decides WHEN the running process should give up the CPU and WHICH ready process goes next,
   but never switches processes itself: it raises a CONTEXT_SWITCH_IRQ software interrupt,
   and the dispatcher performs the switch when the kernel handles that interrupt.
   ------------ */

namespace TSOS {
    export class Scheduler {
        // "rr" = Round Robin, "fcfs" = First Come First Served, "priority" = non-preemptive priority.
        public algorithm: string = "rr";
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

        // Full name of the current algorithm, for getschedule and the Scheduler panel.
        public algorithmName(): string {
            if (this.algorithm === "fcfs") {
                return "First Come First Served";
            } else if (this.algorithm === "priority") {
                return "Non-preemptive priority";
            }
            return "Round Robin";
        }

        // Takes the next process to run out of the Ready queue, or returns null if it is empty.
        // Round Robin and FCFS both take the front of the queue (the process that has waited longest).
        // Priority takes the lowest priority number; ties go to the one that has waited longest.
        public nextProcess(): ProcessControlBlock | null {
            if (this.algorithm !== "priority") {
                return _ReadyQueue.dequeue();
            }
            let best: ProcessControlBlock | null = null;
            for (let i = 0; i < _ReadyQueue.getSize(); i++) {
                const waiting: ProcessControlBlock = _ReadyQueue.q[i];
                if (best === null || waiting.priority < best.priority) {
                    best = waiting;
                }
            }
            if (best !== null) {
                _ReadyQueue.remove(best);
            }
            return best;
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
            // Only Round Robin preempts. FCFS and priority let the running process finish.
            if (this.algorithm !== "rr") {
                return;
            }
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
