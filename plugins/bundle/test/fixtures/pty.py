"""Runs a command on a new pseudo-terminal the way `curl ... | sh` runs in a terminal window.

usage: pty.py STDIN_FILE STEPS_JSON TIMEOUT_SECONDS COMMAND...
The command is in a new session whose controlling terminal is the pseudo-terminal; standard input
comes from STDIN_FILE, standard output and error go to the terminal. Each step is [wait, send]:
once `wait` appears in the output after the previous step's match, `send` is typed. A leading step
whose wait is null is typed before the command starts.
Prints {code, output, terminalKept, stepsLeft} as JSON; code is null when the timeout killed it.
"""
import fcntl
import json
import os
import select
import signal
import subprocess
import sys
import termios
import time


def settings(fd):
    attrs = termios.tcgetattr(fd)
    # BSD raises PENDIN by itself when line mode comes back; no program saves or restores it.
    attrs[3] &= ~getattr(termios, 'PENDIN', 0)
    return attrs


def session(terminal, stdin_file, command, report):
    """Leads the session and outlives the command, so the terminal can still be read afterwards."""
    os.setsid()
    fcntl.ioctl(terminal, termios.TIOCSCTTY, 0)
    before = settings(terminal)
    keyed = (signal.SIGINT, signal.SIGQUIT)  # Ctrl-C and Ctrl-\ reach the whole group.
    for s in keyed:
        signal.signal(s, signal.SIG_IGN)
    with open(stdin_file, 'rb') as stdin:
        code = subprocess.call(command, stdin=stdin, stdout=terminal, stderr=terminal,
                               preexec_fn=lambda: [signal.signal(s, signal.SIG_DFL) for s in keyed])
    os.write(report, json.dumps({'code': code, 'terminalKept': settings(terminal) == before}).encode())


def main():
    stdin_file, steps, timeout, *command = sys.argv[1:]
    steps = json.loads(steps)
    master, terminal = os.openpty()
    report_in, report_out = os.pipe()
    while steps and steps[0][0] is None:
        os.write(master, steps.pop(0)[1].encode())
    pid = os.fork()
    if pid == 0:
        try:
            os.close(master)
            os.close(report_in)
            session(terminal, stdin_file, command, report_out)
        finally:
            os._exit(0)
    os.close(terminal)
    os.close(report_out)

    output = b''
    seen = 0
    deadline = time.monotonic() + float(timeout)
    while True:
        if steps:
            wait, send = (part.encode() for part in steps[0])
            at = output.find(wait, seen)
            if at >= 0:
                seen = at + len(wait)
                # Printing comes before reading: give the command time to start waiting for the key.
                time.sleep(0.2)
                os.write(master, send)
                steps.pop(0)
                continue
        left = deadline - time.monotonic()
        if left <= 0:
            os.killpg(pid, signal.SIGKILL)
            break
        if not select.select([master], [], [], left)[0]:
            continue
        try:
            chunk = os.read(master, 4096)
        except OSError:  # Linux answers EIO once nothing holds the terminal.
            break
        if not chunk:
            break
        output += chunk

    report = os.read(report_in, 4096)
    os.waitpid(pid, 0)
    result = json.loads(report) if report else {'code': None, 'terminalKept': False}
    print(json.dumps({**result, 'output': output.decode('utf-8', 'replace'), 'stepsLeft': len(steps)}))


main()
