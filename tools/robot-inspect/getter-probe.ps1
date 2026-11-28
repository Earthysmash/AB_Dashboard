# READ-ONLY: find which robot HTTP RPC port serves each *getter* (Get... methods only).
# 404 = not on that port. Anything else = served there. Never calls Start/Set/Stop/Execute/motion methods.
param([switch]$Extra)
$targets = @(
    @{ Host = '10.0.1.41'; Ports = @(50000, 50001, 50099, 53176, 57902) },
    @{ Host = '10.0.1.40'; Ports = @(50080, 50091) },
    @{ Host = '10.0.1.42'; Ports = @(50080) }
)
if ($Extra) {
    # Remaining listening ports from `ss -ltn` (soc1 + soc0), excluding SSH/DNS/RPC-bind/MQTT/cobridge.
    $targets = @(
        @{ Host = '10.0.1.41'; Ports = @(1667, 1668, 1669, 1670, 1671, 1672, 54176, 57903) },
        @{ Host = '10.0.1.40'; Ports = @(5000, 51057, 52652, 51260, 53652, 57904, 57905) }
    )
}
$getters = @(
    @('SLAMLocalizationService', 'SLAMGetCurrentLocalizationState', '{}'),
    @('HalBmsService', 'GetBmsState', '{}'),
    @('EmAppService', 'GetAllAppInfos', '{}')
)
if (-not $Extra) { $getters += , @('LocalizationService', 'GetTopoMsgs', '{"command":"TopoCommand_GET_TOPO_MSG"}') }
foreach ($g in $getters) { if ($g[1] -notlike 'Get*' -and $g[1] -notlike 'SLAMGet*') { throw "refusing non-getter $($g[1])" } }

function Invoke-Get([string]$h, [int]$p, [string]$svc, [string]$m, [string]$json) {
    $req = [System.Net.HttpWebRequest]::Create("http://${h}:$p/rpc/aimdk.protocol.$svc/$m")
    $req.Method = 'POST'; $req.Proxy = $null; $req.ContentType = 'application/json'; $req.Timeout = 4000; $req.ReadWriteTimeout = 4000
    $b = [Text.Encoding]::UTF8.GetBytes($json); $req.ContentLength = $b.Length
    try { $s = $req.GetRequestStream(); $s.Write($b, 0, $b.Length); $s.Close(); $r = $req.GetResponse() }
    catch [System.Net.WebException] { $r = $_.Exception.Response; if (-not $r) { return @{ Code = 'ERR'; Body = $_.Exception.Message } } }
    $t = (New-Object IO.StreamReader($r.GetResponseStream())).ReadToEnd(); $c = [int]$r.StatusCode; $r.Close()
    @{ Code = $c; Body = $t }
}
foreach ($g in $getters) {
    $found = $false
    foreach ($t in $targets) { foreach ($p in $t.Ports) {
        $res = Invoke-Get $t.Host $p $g[0] $g[1] $g[2]
        if ($res.Code -ne 404 -and $res.Code -ne 'ERR') {
            $found = $true
            $body = [regex]::Replace($res.Body, '"([A-Za-z0-9+/=]{200,})"', { param($x) '"<' + $x.Groups[1].Value.Length + ' chars base64>"' })
            "{0}/{1} @ {2}:{3} -> HTTP {4}`n    {5}" -f $g[0], $g[1], $t.Host, $p, $res.Code, $body.Substring(0, [Math]::Min(1200, $body.Length))
        }
    } }
    if (-not $found) { "{0}/{1}: not found on any probed port" -f $g[0], $g[1] }
}
