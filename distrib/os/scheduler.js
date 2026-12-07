"use strict";
/* ------------
   Scheduler.ts

   Round Robin CPU scheduler. It decides WHEN the running process should give up the CPU,
   but never switches processes itself: it raises a CONTEXT_SWITCH_IRQ software interrupt,
   and the dispatcher performs the switch when the kernel handles that interrupt.
   ------------ */
var TSOS;
(function (TSOS) {
    class Scheduler {
        quantum = DEFAULT_QUANTUM;
        // CPU cycles the running process has used in its current turn.
        cyclesUsed = 0;
        // True from the moment a switch is requested until the dispatcher handles it,
        // so only one context switch interrupt is ever waiting in the queue.
        switchPending = false;
        // Moves a resident process into the Ready queue.
        admit(process) {
            process.state = "ready";
            _ReadyQueue.enqueue(process);
            _Kernel.krnTrace("Scheduler: PID " + process.pid + " added to the Ready queue.");
            // An idle CPU should pick up the new process right away.
            if (_MemoryManager.currentProcess === null) {
                this.requestContextSwitch("CPU is idle");
            }
        }
        requestContextSwitch(reason) {
            if (this.switchPending) {
                return;
            }
            this.switchPending = true;
            _Kernel.krnTrace("Scheduler: context switch requested (" + reason + ").");
            _KernelInterruptQueue.enqueue(new TSOS.Interrupt(CONTEXT_SWITCH_IRQ, []));
        }
        // Called by the kernel after every completed CPU instruction cycle.
        afterCycle() {
            const running = _MemoryManager.currentProcess;
            if (running !== null) {
                running.turnaround++;
            }
            // Every process sitting in the Ready queue spent this cycle waiting.
            for (let i = 0; i < _ReadyQueue.getSize(); i++) {
                const waiting = _ReadyQueue.q[i];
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
                }
                else {
                    this.requestContextSwitch("quantum of " + this.quantum + " expired for PID " + running.pid);
                }
            }
        }
    }
    TSOS.Scheduler = Scheduler;
})(TSOS || (TSOS = {}));
//# sourceMappingURL=scheduler.js.map