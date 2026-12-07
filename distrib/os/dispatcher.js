"use strict";
/* ------------
   Dispatcher.ts

   Performs context switches. The kernel calls contextSwitch() when it handles a
   CONTEXT_SWITCH_IRQ, which only happens between complete CPU instruction cycles.
   ------------ */
var TSOS;
(function (TSOS) {
    class Dispatcher {
        contextSwitch() {
            _Mode = 0; // Kernel mode while the switch happens.
            _Scheduler.switchPending = false;
            // Save the outgoing process and send it to the back of the Ready queue (only Round Robin preempts).
            const previous = _MemoryManager.currentProcess;
            if (previous !== null && previous.state === "running") {
                _CPU.saveState(previous);
                previous.state = "ready";
                _ReadyQueue.enqueue(previous);
            }
            _MemoryManager.currentProcess = null;
            _CPU.isExecuting = false;
            const next = _Scheduler.nextProcess();
            if (next === null) {
                _Kernel.krnTrace("Dispatcher: Ready queue is empty, CPU is idle.");
                return;
            }
            // A process waiting on the disk must be rolled into memory before it can run.
            try {
                _MemoryManager.swapIn(next);
            }
            catch (error) {
                const reason = error instanceof Error ? error.message : "disk error.";
                _Kernel.krnTerminateProcess(next.pid, "Could not roll in from disk: " + reason);
                _Scheduler.requestContextSwitch("swap failed");
                return;
            }
            // Restore the incoming process's registers and point the base/limit registers at its partition.
            _CPU.loadState(next);
            _MemoryAccessor.setBounds(next.base, next.limit);
            next.state = "running";
            _MemoryManager.currentProcess = next;
            _Scheduler.cyclesUsed = 0;
            _CPU.isExecuting = true;
            _Mode = 1; // Back to user mode for the program.
            if (previous !== null && previous !== next) {
                _Kernel.krnTrace("Dispatcher: switched from PID " + previous.pid + " to PID " + next.pid + ".");
            }
            else {
                _Kernel.krnTrace("Dispatcher: running PID " + next.pid + ".");
            }
        }
    }
    TSOS.Dispatcher = Dispatcher;
})(TSOS || (TSOS = {}));
//# sourceMappingURL=dispatcher.js.map