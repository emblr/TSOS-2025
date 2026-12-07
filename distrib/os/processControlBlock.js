"use strict";
var TSOS;
(function (TSOS) {
    class ProcessControlBlock {
        pid;
        segment;
        base;
        limit;
        state = "resident";
        location = "Memory";
        priority = 0;
        PC = 0;
        IR = 0;
        Acc = 0;
        Xreg = 0;
        Yreg = 0;
        Zflag = 0;
        // Measured in CPU cycles: turnaround runs from admission to termination,
        // wait is the part of that time spent sitting in the Ready queue.
        turnaround = 0;
        wait = 0;
        constructor(pid, segment, base, limit) {
            this.pid = pid;
            this.segment = segment;
            this.base = base;
            this.limit = limit;
        }
    }
    TSOS.ProcessControlBlock = ProcessControlBlock;
})(TSOS || (TSOS = {}));
//# sourceMappingURL=processControlBlock.js.map