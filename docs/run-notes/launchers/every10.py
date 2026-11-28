"""Filter watch_run.py output: pass ANOMALY (transport or edits), log anomalies, END, Traceback, and the first STATUS
line that crosses each multiple of 10 days."""
import re, sys
last = {}
for line in sys.stdin:
    m = re.match(r"(\S+) STATUS days (\d+)-(\d+):", line)
    if m:
        run, end = m.group(1), int(m.group(3))
        if end // 10 > last.get(run, int(m.group(2)) - 1) // 10:
            print(line, end="", flush=True)
        last[run] = end
    elif re.search(r"END|Traceback|ANOMALY log|ANOMALY.*(refused edits [1-9]|transport_bad [2-9])", line):
        print(line, end="", flush=True)
