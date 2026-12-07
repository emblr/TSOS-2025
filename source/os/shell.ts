/* ------------
   Shell.ts

   The OS Shell - The "command line interface" (CLI) for the console.

    Note: While fun and learning are the primary goals of all enrichment center activities,
          serious injuries may occur when trying to write your own Operating System.
   ------------ */

// TODO: Write a base class / prototype for system services and let Shell inherit from it.

module TSOS {
    export class Shell {
        // Properties
        public promptStr = ">";
        public commandList: ShellCommand[] = [];
        // The command line exactly as typed. Splitting on spaces drops repeated spaces, so write uses this.
        public lastInput: string = "";
        public curses = "[fuvg],[cvff],[shpx],[phag],[pbpxfhpxre],[zbgureshpxre],[gvgf]";
        public apologies = "[sorry]";

        constructor() {
        }

        public init() {
            var sc: ShellCommand;
            //
            // Load the command list.

            // ver
            sc = new ShellCommand(this.shellVer,
                "ver",
                "- Displays the current version data.");
            this.commandList[this.commandList.length] = sc;

            // help
            sc = new ShellCommand(this.shellHelp,
                "help",
                "- This is the help command. Seek help.");
            this.commandList[this.commandList.length] = sc;

            // shutdown
            sc = new ShellCommand(this.shellShutdown,
                "shutdown",
                "- Shuts down the virtual OS but leaves the underlying host / hardware simulation running.");
            this.commandList[this.commandList.length] = sc;

            // cls
            sc = new ShellCommand(this.shellCls,
                "cls",
                "- Clears the screen and resets the cursor position.");
            this.commandList[this.commandList.length] = sc;

            // man <topic>
            sc = new ShellCommand(this.shellMan,
                "man",
                "<topic> - Displays the MANual page for <topic>.");
            this.commandList[this.commandList.length] = sc;

            // trace <on | off>
            sc = new ShellCommand(this.shellTrace,
                "trace",
                "<on | off> - Turns the OS trace on or off.");
            this.commandList[this.commandList.length] = sc;

            // rot13 <string>
            sc = new ShellCommand(this.shellRot13,
                "rot13",
                "<string> - Does rot13 obfuscation on <string>.");
            this.commandList[this.commandList.length] = sc;

            // prompt <string>
            sc = new ShellCommand(this.shellPrompt,
                "prompt",
                "<string> - Sets the prompt.");
            this.commandList[this.commandList.length] = sc;

            sc = new ShellCommand(this.shellDate,
                "date",
                " - Displays the date and time");
            this.commandList[this.commandList.length] = sc;

            sc = new ShellCommand(this.shellWhereAmI,
                "whereami",
                " - Displays current location");
            this.commandList[this.commandList.length] = sc;
            // ps  - list the running processes and their IDs
            // kill <id> - kills the specified process id.

            sc = new ShellCommand(this.shellStatus, "status", "<message> - Sets the taskbar status.");
            this.commandList[this.commandList.length] = sc;

            this.commandList.push(new ShellCommand(this.shellLoad, "load", "[priority] - Loads hex program input into memory and returns a PID. Lower priority numbers run first."));
            this.commandList.push(new ShellCommand(this.shellRun, "run", "<pid> - Executes a loaded program."));
            this.commandList.push(new ShellCommand(this.shellRunAll, "runall", "- Executes all loaded programs."));
            this.commandList.push(new ShellCommand(this.shellPs, "ps", "- Lists the PID and state of all processes."));
            this.commandList.push(new ShellCommand(this.shellKill, "kill", "<pid> - Kills one process."));
            this.commandList.push(new ShellCommand(this.shellKillAll, "killall", "- Kills all processes."));
            this.commandList.push(new ShellCommand(this.shellQuantum, "q", "<int> - Sets the Round Robin quantum (CPU cycles)."));
            this.commandList.push(new ShellCommand(this.shellGetSchedule, "getschedule", "- Shows the CPU scheduling algorithm."));
            this.commandList.push(new ShellCommand(this.shellSetSchedule, "setschedule", "<rr|fcfs|priority> - Sets the CPU scheduling algorithm."));
            this.commandList.push(new ShellCommand(this.shellClearMem, "clearmem", "- Clears all memory partitions."));
            this.commandList.push(new ShellCommand(this.shellFormat, "format", "[-quick] - Initializes the disk."));
            this.commandList.push(new ShellCommand(this.shellCreate, "create", "<filename> - Creates a file."));
            this.commandList.push(new ShellCommand(this.shellRead, "read", "<filename> - Displays a file's contents."));
            this.commandList.push(new ShellCommand(this.shellWrite, "write", "<filename> \"data\" - Writes the data to a file."));
            this.commandList.push(new ShellCommand(this.shellDelete, "delete", "<filename> - Removes a file."));
            this.commandList.push(new ShellCommand(this.shellCopy, "copy", "<existing> <new> - Copies a file."));
            this.commandList.push(new ShellCommand(this.shellRename, "rename", "<current> <new> - Renames a file."));
            this.commandList.push(new ShellCommand(this.shellLink, "link", "<existing> <new> - Gives a file a second name that shares its data."));
            this.commandList.push(new ShellCommand(this.shellLs, "ls", "[-a] - Lists the files on the disk. -a adds hidden files, sizes, and dates."));
            this.commandList.push(new ShellCommand(this.shellChkdsk, "chkdsk", "- Checks the disk: frees orphaned blocks and recovers deleted files."));
            this.commandList.push(new ShellCommand(this.shellDefrag, "defrag", "- Moves each file's data blocks next to each other."));
            this.commandList.push(new ShellCommand(this.shellAlias, "alias", "<command> <new name> - Lets a second name run a command."));
            this.commandList.push(new ShellCommand(this.shellBSOD, "bsod", "- Triggers a kernel error to test the blue screen."));
            this.commandList.push(new ShellCommand(this.shellDirewolf, "direwolf", "[name] - Calls a direwolf to guard Winterfell."));
            // Greet with the version and command list so the console isn't empty after booting.
            this.shellVer([]);
            _StdOut.advanceLine();
            this.shellHelp([]);
            _StdOut.advanceLine();
            // Display the initial prompt.
            this.putPrompt();
        }

        public getCommandMatches(prefix: string): string[] {
            return this.commandList
                .map(command => command.command)
                .filter(command => command.indexOf(prefix.toLowerCase()) === 0)
                .sort();
        }

        public putPrompt() {
            _StdOut.putText(this.promptStr);
        }

        public handleInput(buffer) {
            if (_Kernel.isShutdown) {
                return;
            }
            _Kernel.krnTrace("Shell Command~" + buffer);
            this.lastInput = buffer;
            //
            // Parse the input...
            //
            var userCommand = this.parseInput(buffer);
            // ... and assign the command and args to local variables.
            var cmd = userCommand.command;
            var args = userCommand.args;
            //
            // Determine the command and execute it.
            //
            // TypeScript/JavaScript may not support associative arrays in all browsers so we have to iterate over the
            // command list in attempt to find a match. 
            // TODO: Is there a better way? Probably. Someone work it out and tell me in class.
            var index: number = 0;
            var found: boolean = false;
            var fn = undefined;
            while (!found && index < this.commandList.length) {
                if (this.commandList[index].command === cmd) {
                    found = true;
                    fn = this.commandList[index].func;
                } else {
                    ++index;
                }
            }
            if (found) {
                this.execute(fn, args);  // Note that args is always supplied, though it might be empty.
            } else {
                // It's not found, so check for curses and apologies before declaring the command invalid.
                if (this.curses.indexOf("[" + Utils.rot13(cmd) + "]") >= 0) {     // Check for curses.
                    this.execute(this.shellCurse);
                } else if (this.apologies.indexOf("[" + cmd + "]") >= 0) {        // Check for apologies.
                    this.execute(this.shellApology);
                } else { // It's just a bad command. {
                    this.execute(this.shellInvalidCommand);
                }
            }
        }

        // Note: args is an optional parameter, ergo the ? which allows TypeScript to understand that.
        public execute(fn, args?) {
            // We just got a command, so advance the line...
            _StdOut.advanceLine();
            // ... call the command function passing in the args with some über-cool functional programming ...
            fn(args);
            // A shutdown or kernel trap must not print over the final screen.
            if (_Kernel.isShutdown) {
                return;
            }
            // Check to see if we need to advance the line again
            if (_StdOut.currentXPosition > 0) {
                _StdOut.advanceLine();
            }
            // ... and finally write the prompt again.
            this.putPrompt();
        }

        public parseInput(buffer: string): UserCommand {
            var retVal = new UserCommand();

            // 1. Remove leading and trailing spaces.
            buffer = Utils.trim(buffer);



            // 3. Separate on spaces so we can determine the command and command-line args, if any.
            var tempList = buffer.split(" ");

            // 4. Take the first (zeroth) element and use that as the command.
            var cmd = tempList.shift();  // Yes, you can do that to an array in JavaScript. See the Queue class.
            // 4.1 Remove any left-over spaces.
            cmd = Utils.trim(cmd).toLowerCase();
            // 4.2 Record it in the return value.
            retVal.command = cmd;

            // 5. Now create the args array from what's left.
            for (var i in tempList) {
                var arg = Utils.trim(tempList[i]);
                if (arg != "") {
                    retVal.args[retVal.args.length] = tempList[i];
                }
            }
            return retVal;
        }

        //
        // Shell Command Functions. Kinda not part of Shell() class exactly, but
        // called from here, so kept here to avoid violating the law of least astonishment.
        //
        public shellInvalidCommand() {
            _StdOut.putText("Invalid Command. ");
            if (_SarcasticMode) {
                _StdOut.putText("Unbelievable. You, [subject name here],");
                _StdOut.advanceLine();
                _StdOut.putText("must be the pride of [subject hometown here].");
            } else {
                _StdOut.putText("Type 'help' for, well... help.");
            }
        }

        public shellCurse() {
            _StdOut.putText("Oh, so that's how it's going to be, eh? Fine.");
            _StdOut.advanceLine();
            _StdOut.putText("Bitch.");
            _SarcasticMode = true;
        }

        public shellApology() {
            if (_SarcasticMode) {
                _StdOut.putText("I think we can put our differences behind us.");
                _StdOut.advanceLine();
                _StdOut.putText("For science . . . You monster.");
                _SarcasticMode = false;
            } else {
                _StdOut.putText("For what?");
            }
        }

        // Although args is unused in some of these functions, it is always provided in the 
        // actual parameter list when this function is called, so I feel like we need it.

        public shellVer(args: string[]) {
            _StdOut.putText(APP_NAME + " version " + APP_VERSION);
        }

        public shellHelp(args: string[]) {
            _StdOut.putText("Commands:");
            for (var i in _OsShell.commandList) {
                _StdOut.advanceLine();
                _StdOut.putText("  " + _OsShell.commandList[i].command + " " + _OsShell.commandList[i].description);
            }
        }

        public shellShutdown(args: string[]) {
            _StdOut.putText("Shutting down...");
            // Call Kernel shutdown routine.
            _Kernel.krnShutdown();
        }

        public shellCls(args: string[]) {
            _StdOut.clearScreen();
            _StdOut.resetXY();
        }

        public shellMan(args: string[]) {
            if (args.length > 0) {
                var topic = args[0];
                switch (topic) {
                    case "help":
                        _StdOut.putText("Help displays a list of (hopefully) valid commands.");
                        break;
                    // TODO: Make descriptive MANual page entries for the the rest of the shell commands here.
                    default:
                        _StdOut.putText("No manual entry for " + args[0] + ".");
                }
            } else {
                _StdOut.putText("Usage: man <topic>  Please supply a topic.");
            }
        }

        public shellTrace(args: string[]) {
            if (args.length > 0) {
                var setting = args[0];
                switch (setting) {
                    case "on":
                        if (_Trace && _SarcasticMode) {
                            _StdOut.putText("Trace is already on, doofus.");
                        } else {
                            _Trace = true;
                            _StdOut.putText("Trace ON");
                        }
                        break;
                    case "off":
                        _Trace = false;
                        _StdOut.putText("Trace OFF");
                        break;
                    default:
                        _StdOut.putText("Invalid arguement.  Usage: trace <on | off>.");
                }
            } else {
                _StdOut.putText("Usage: trace <on | off>");
            }
        }

        public shellRot13(args: string[]) {
            if (args.length > 0) {
                // Requires Utils.ts for rot13() function.
                _StdOut.putText(args.join(' ') + " = '" + Utils.rot13(args.join(' ')) + "'");
            } else {
                _StdOut.putText("Usage: rot13 <string>  Please supply a string.");
            }
        }

        public shellPrompt(args: string[]) {
            if (args.length > 0) {
                _OsShell.promptStr = args[0];
            } else {
                _StdOut.putText("Usage: prompt <string>  Please supply a string.");
            }
        }

        public shellDate(args: string[]){
            _StdOut.putText(US_FORMAT.format(new Date()));
        }

        public shellWhereAmI(args: string[]){
            _StdOut.putText(LOCATION);
        }

        public shellStatus(args: string[]): void{
            if(args.length === 0){
                _StdOut.putText("Usage: status <message>");
            }else{
                _StatusMessage = args.join(" ")
            }
        }

        public shellLoad(args: string[]): void {
            if (args.length > 1 || (args.length === 1 && !/^\d+$/.test(args[0]))) {
                _StdOut.putText("Usage: load [priority] (reads the Program Input area; priority is a whole number, default 0)");
                return;
            }
            const priority = args.length === 1 ? Number(args[0]) : 0;
            const input = Control.hostReadProgramInput();
            if (input.trim() === "") {
                _StdOut.putText("Program input is empty. Enter hex digits first.");
            } else if (/[^0-9a-fA-F\s]/.test(input)) {
                _StdOut.putText("Invalid input: use only hex digits (0-9, A-F), spaces, and line breaks.");
            } else {
                // Programs are often pasted across several lines, so any whitespace separates bytes.
                const hex = input.replace(/\s/g, "");
                if (hex.length % 2 !== 0) {
                    _StdOut.putText("Invalid input: each byte needs two hex digits.");
                    return;
                }
                const program: number[] = [];
                for (let i = 0; i < hex.length; i += 2) {
                    program.push(parseInt(hex.slice(i, i + 2), 16));
                }
                try {
                    const process = _MemoryManager.load(program);
                    process.priority = priority;
                    if (process.location === "Disk") {
                        _StdOut.putText("Loaded PID " + process.pid + " (" + program.length + " bytes, priority " + priority + ") to disk; memory is full.");
                    } else {
                        _StdOut.putText("Loaded PID " + process.pid + " (" + program.length + " bytes, priority " + priority + ") into partition " + process.segment + ".");
                    }
                } catch (error) {
                    _StdOut.putText(error instanceof Error ? error.message : "Unable to load program.");
                }
            }
        }

        public shellRun(args: string[]): void {
            if (args.length !== 1 || !/^\d+$/.test(args[0]) || !Number.isSafeInteger(Number(args[0]))) {
                _StdOut.putText("Usage: run <pid> (PID must be a nonnegative integer)");
                return;
            }
            try {
                _Kernel.krnRunProgram(Number(args[0]));
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to run program.");
            }
        }

        public shellRunAll(args: string[]): void {
            const started = _Kernel.krnRunAll();
            if (started === 0) {
                _StdOut.putText("No loaded programs to run.");
            } else {
                _StdOut.putText("Running " + started + " program(s).");
            }
        }

        public shellPs(args: string[]): void {
            let found = false;
            for (let i = 0; i < _MemoryManager.residentList.length; i++) {
                const process = _MemoryManager.residentList[i];
                if (process.state !== "terminated") {
                    if (found) {
                        _StdOut.advanceLine();
                    }
                    _StdOut.putText("PID " + process.pid + ": " + process.state + " (" + process.location + ")");
                    found = true;
                }
            }
            if (!found) {
                _StdOut.putText("No processes.");
            }
        }

        public shellKill(args: string[]): void {
            if (args.length !== 1 || !/^\d+$/.test(args[0])) {
                _StdOut.putText("Usage: kill <pid>");
                return;
            }
            const pid = Number(args[0]);
            const process = _MemoryManager.getProcess(pid);
            if (process === null) {
                _StdOut.putText("No process with PID " + pid + ".");
            } else if (process.state === "terminated") {
                _StdOut.putText("PID " + pid + " has already terminated.");
            } else {
                _Kernel.krnTerminateProcess(pid, "Killed.", false);
            }
        }

        public shellKillAll(args: string[]): void {
            let killed = 0;
            for (let i = 0; i < _MemoryManager.residentList.length; i++) {
                const process = _MemoryManager.residentList[i];
                if (process.state !== "terminated") {
                    _Kernel.krnTerminateProcess(process.pid, "Killed.", false);
                    killed++;
                }
            }
            if (killed === 0) {
                _StdOut.putText("No processes to kill.");
            }
        }

        public shellQuantum(args: string[]): void {
            if (args.length !== 1 || !/^\d+$/.test(args[0]) || Number(args[0]) < 1) {
                _StdOut.putText("Usage: q <int> (a whole number of CPU cycles, at least 1)");
                return;
            }
            _Scheduler.quantum = Number(args[0]);
            _Kernel.krnTrace("Scheduler: quantum set to " + _Scheduler.quantum + ".");
            _StdOut.putText("Quantum set to " + _Scheduler.quantum + " cycles.");
        }

        public shellGetSchedule(args: string[]): void {
            _StdOut.putText("Scheduling algorithm: " + _Scheduler.algorithmName() + " (" + _Scheduler.algorithm + ").");
        }

        // The new algorithm takes effect at the next scheduling decision; the running process is not interrupted.
        public shellSetSchedule(args: string[]): void {
            if (args.length !== 1 || (args[0] !== "rr" && args[0] !== "fcfs" && args[0] !== "priority")) {
                _StdOut.putText("Usage: setschedule <rr|fcfs|priority>");
                return;
            }
            _Scheduler.algorithm = args[0];
            _Scheduler.cyclesUsed = 0;
            _Kernel.krnTrace("Scheduler: algorithm set to " + _Scheduler.algorithmName() + ".");
            _StdOut.putText("Scheduling algorithm set to " + _Scheduler.algorithmName() + ".");
        }

        public shellClearMem(args: string[]): void {
            // Wiping memory under a running or waiting program would corrupt it, so refuse until they are done.
            if (_MemoryManager.currentProcess !== null || !_ReadyQueue.isEmpty()) {
                _StdOut.putText("Cannot clear memory while processes are running. Use killall first.");
                return;
            }
            _MemoryManager.clearMemory();
            _StdOut.putText("Memory cleared.");
        }

        //
        // Disk commands. The disk driver does the work and throws an Error with a message on failure.
        //
        public shellFormat(args: string[]): void {
            if (args.length > 1 || (args.length === 1 && args[0] !== "-quick")) {
                _StdOut.putText("Usage: format [-quick]");
                return;
            }
            for (let i = 0; i < _MemoryManager.residentList.length; i++) {
                const process = _MemoryManager.residentList[i];
                if (process.state !== "terminated" && process.location === "Disk") {
                    _StdOut.putText("Cannot format while PID " + process.pid + " is swapped to disk. Kill it first.");
                    return;
                }
            }
            const quick = args.length === 1;
            _krnDiskDriver.format(quick);
            _StdOut.putText(quick ? "Disk quick formatted." : "Disk formatted.");
        }

        public shellCreate(args: string[]): void {
            if (args.length !== 1) {
                _StdOut.putText("Usage: create <filename>");
                return;
            }
            try {
                _krnDiskDriver.createFile(args[0]);
                _StdOut.putText("Created " + args[0] + ".");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to create file.");
            }
        }

        public shellRead(args: string[]): void {
            if (args.length !== 1) {
                _StdOut.putText("Usage: read <filename>");
                return;
            }
            try {
                const text = _krnDiskDriver.readFile(args[0]);
                if (text === "") {
                    _StdOut.putText(args[0] + " is empty.");
                } else {
                    _StdOut.putText(text);
                }
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to read file.");
            }
        }

        public shellWrite(args: string[]): void {
            // Take the data from the line as typed, from the first quote to the last, so spacing is kept.
            const line = _OsShell.lastInput.trim();
            const start = line.indexOf("\"");
            const end = line.length - 1;
            if (args.length < 2 || args[0].indexOf("\"") !== -1 || args[1].charAt(0) !== "\"" ||
                end <= start || line.charAt(end) !== "\"") {
                _StdOut.putText("Usage: write <filename> \"data\"");
                return;
            }
            try {
                _krnDiskDriver.writeFile(args[0], line.substring(start + 1, end));
                _StdOut.putText("Wrote to " + args[0] + ".");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to write file.");
            }
        }

        public shellDelete(args: string[]): void {
            if (args.length !== 1) {
                _StdOut.putText("Usage: delete <filename>");
                return;
            }
            try {
                _krnDiskDriver.deleteFile(args[0]);
                _StdOut.putText("Deleted " + args[0] + ".");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to delete file.");
            }
        }

        public shellCopy(args: string[]): void {
            if (args.length !== 2) {
                _StdOut.putText("Usage: copy <existing filename> <new filename>");
                return;
            }
            try {
                _krnDiskDriver.copyFile(args[0], args[1]);
                _StdOut.putText("Copied " + args[0] + " to " + args[1] + ".");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to copy file.");
            }
        }

        public shellRename(args: string[]): void {
            if (args.length !== 2) {
                _StdOut.putText("Usage: rename <current filename> <new filename>");
                return;
            }
            try {
                _krnDiskDriver.renameFile(args[0], args[1]);
                _StdOut.putText("Renamed " + args[0] + " to " + args[1] + ".");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to rename file.");
            }
        }

        public shellChkdsk(args: string[]): void {
            if (args.length !== 0) {
                _StdOut.putText("Usage: chkdsk");
                return;
            }
            try {
                // Free orphans first so recovery sees the true list of free blocks.
                const freed = _krnDiskDriver.reclaimOrphans();
                _StdOut.putText("Reclaimed " + freed + " orphaned block(s).");
                _StdOut.advanceLine();
                const messages = _krnDiskDriver.recoverFiles();
                for (let i = 0; i < messages.length; i++) {
                    _StdOut.putText(messages[i]);
                    _StdOut.advanceLine();
                }
                if (messages.length === 0) {
                    _StdOut.putText("No deleted files to recover.");
                    _StdOut.advanceLine();
                }
                _StdOut.putText("chkdsk complete.");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to check the disk.");
            }
        }

        public shellDefrag(args: string[]): void {
            if (args.length !== 0) {
                _StdOut.putText("Usage: defrag");
                return;
            }
            try {
                const used = _krnDiskDriver.defragment();
                _StdOut.putText("Disk defragmented. Files now fill " + used + " data block(s) in a row from 1:0:0.");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to defragment the disk.");
            }
        }

        // Adds a new entry to the command list that runs the same function as the existing command,
        // so either name works (it also shows in help and tab completion). Aliases last until a reset.
        public shellAlias(args: string[]): void {
            if (args.length !== 2) {
                _StdOut.putText("Usage: alias <existing command> <new name>");
                return;
            }
            // Commands are matched in lowercase, so store the alias that way too.
            const existing = args[0].toLowerCase();
            const name = args[1].toLowerCase();
            let fn = null;
            for (let i = 0; i < _OsShell.commandList.length; i++) {
                if (_OsShell.commandList[i].command === name) {
                    _StdOut.putText(name + " is already a command.");
                    return;
                }
                if (_OsShell.commandList[i].command === existing) {
                    fn = _OsShell.commandList[i].func;
                }
            }
            if (fn === null) {
                _StdOut.putText("No command named " + existing + ".");
                return;
            }
            _OsShell.commandList.push(new ShellCommand(fn, name, "- Alias for " + existing + "."));
            _Kernel.krnTrace("Shell: " + name + " is now an alias for " + existing + ".");
            _StdOut.putText(name + " now runs " + existing + ".");
        }

        public shellLink(args: string[]): void {
            if (args.length !== 2) {
                _StdOut.putText("Usage: link <existing filename> <new filename>");
                return;
            }
            try {
                _krnDiskDriver.linkFile(args[0], args[1]);
                _StdOut.putText("Linked " + args[1] + " to " + args[0] + ". Both names share the same data.");
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to link file.");
            }
        }

        public shellLs(args: string[]): void {
            if (args.length > 1 || (args.length === 1 && args[0] !== "-a")) {
                _StdOut.putText("Usage: ls [-a]");
                return;
            }
            try {
                if (args.length === 1) {
                    const lines = _krnDiskDriver.listDetails();
                    for (let i = 0; i < lines.length; i++) {
                        if (i > 0) {
                            _StdOut.advanceLine();
                        }
                        _StdOut.putText(lines[i]);
                    }
                    if (lines.length === 0) {
                        _StdOut.putText("No files.");
                    }
                    return;
                }
                const names = _krnDiskDriver.listFiles();
                let shown = 0;
                for (let i = 0; i < names.length; i++) {
                    // Files whose names start with a period are hidden.
                    if (names[i].charAt(0) !== ".") {
                        if (shown > 0) {
                            _StdOut.advanceLine();
                        }
                        _StdOut.putText(names[i]);
                        shown++;
                    }
                }
                if (shown === 0) {
                    _StdOut.putText("No files.");
                }
            } catch (error) {
                _StdOut.putText(error instanceof Error ? error.message : "Unable to list files.");
            }
        }

        public shellBSOD(args: string[]): void {
            _Kernel.krnTrapError("Deliberate kernel trap from the bsod command.");
        }

        public shellDirewolf(args: string[]): void {
            const name = args.length > 0 ? args.join(" ") : "Ghost";
            _StdOut.putText(" /\\   /\\");
            _StdOut.advanceLine();
            _StdOut.putText("( o   o )");
            _StdOut.advanceLine();
            _StdOut.putText(" \\  ^  /");
            _StdOut.advanceLine();
            _StdOut.putText("  \\___/");
            _StdOut.advanceLine();
            _StdOut.putText(name + " stands watch over Winterfell.");
        }
    }
}
