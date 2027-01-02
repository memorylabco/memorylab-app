mkdir -p /mnt/cores /tmp/diag 2>/dev/null || { sudo mkdir -p /mnt/cores /tmp/diag; sudo chmod 777 /mnt/cores /tmp/diag; }
sudo chmod 1777 /mnt/cores
sudo systemctl stop apport 2>/dev/null || true
echo 0x7f | sudo tee /proc/self/coredump_filter || true
free -m; df -h /dev/shm /mnt /; nproc; uname -a
( while sleep 2; do echo "$(date +%T) $(free -m | awk '/Mem/{print "used="$3" free="$4" shared="$5" avail="$7} /Swap/{print "swap="$3}' | tr '\n' ' ') shm=$(df -m /dev/shm | awk 'END{print $3"/"$2}') ff=$(pgrep -fc firefox) load=$(cut -d' ' -f1 /proc/loadavg)"; done > /tmp/diag/mem.log ) &
for round in $(seq 1 $ROUNDS); do
rm -rf "$BROWSER_PROFILES"
timeout 1200 npm run test:browser --workspace=ux/webapp-v2 -- --project=firefox --workers=100% ${TESTS:---shard=3/3} > /tmp/diag/out.log 2>/tmp/diag/err.log && result=pass || result=fail
cat /tmp/diag/err.log >> /tmp/diag/errs.log; cat /tmp/diag/out.log >> /tmp/diag/outs.log
echo "DUMPS $(find "$BROWSER_PROFILES" -name '*.dmp' | wc -l)"; mkdir -p /tmp/diag/dumps; find "$BROWSER_PROFILES" -name '*.dmp' -exec cp {} /tmp/diag/dumps/ \;
echo "SEGFAULTS so far $(sudo dmesg | grep -c "segfault at")"; echo "RESULT $ARM round=$round $result crashed=$(grep -cE '^ +Error: .*[Cc]rashed' /tmp/diag/out.log)"
grep -E '✘|Error: |^ +[0-9]+ (passed|failed)' /tmp/diag/out.log | sed 's/^/LINE /' || true
done
echo "MEM peak"; sort -t= -k2 -n -r /tmp/diag/mem.log | head -3; tail -2 /tmp/diag/mem.log
echo "MEM min avail"; awk '{for(i=1;i<=NF;i++) if($i~/^avail=/){split($i,a,"="); print a[2], $0}}' /tmp/diag/mem.log | sort -n | head -2
echo "DMESG"; sudo dmesg -T | grep -iE 'segfault|trap|oom|killed|signal|bus error' | tail -40 || true
du -sm "$BROWSER_PROFILES"; ls "$BROWSER_PROFILES" | wc -l
echo "CORES"; ls -la /mnt/cores
echo "ERR"; grep -E 'MOZ_CRASH|Assertion|Hit |Crash|crash|signal|SIG|memory|###!!!' /tmp/diag/errs.log | grep -v 'Error: page' | cut -c1-400 | tail -60 || true
