# PowerShell

A module with one function per route. Works in Windows PowerShell 5.1 and PowerShell 7. See the [API reference](README.md) for what each field does.

## Module

Save as `DynamicIsland.psm1`:

```powershell
$port = if ($env:DYNAMIC_ISLAND_PORT) { $env:DYNAMIC_ISLAND_PORT } else { $env:WINDOWS_ISLAND_PORT }
$script:IslandUrl = if ($port) { "http://127.0.0.1:$port" } else { "http://127.0.0.1:5199" }

function Invoke-Island([string]$Method, [string]$Path, [hashtable]$Body) {
    $params = @{ Method = $Method; Uri = "$script:IslandUrl$Path" }
    if ($Body) {
        # Send UTF-8 bytes explicitly: Windows PowerShell 5.1 would otherwise mangle accents.
        $params.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Compress))
        $params.ContentType = 'application/json; charset=utf-8'
    }
    Invoke-RestMethod @params
}

function Send-IslandNotification {
    param(
        [Parameter(Mandatory)][string]$Title,
        [string]$Subtitle,
        [string]$Icon = 'bell',
        [string]$Color = '#FFFFFF',
        [double]$Duration = 5,
        [string]$Action
    )
    $body = @{ title = $Title; icon = $Icon; color = $Color; duration = $Duration }
    if ($Subtitle) { $body.subtitle = $Subtitle }
    if ($Action) { $body.action = $Action }
    Invoke-Island POST /notify $body
}

function Set-IslandActivity {
    param(
        [Parameter(Mandatory)][string]$Id,
        [string]$Title,
        [string]$Subtitle,
        [string]$Icon = 'info',
        [string]$Color = '#FFFFFF',
        [Nullable[double]]$Progress,
        [Nullable[double]]$Duration,
        [int]$Priority = 50
    )
    $body = @{ id = $Id; icon = $Icon; color = $Color; priority = $Priority }
    if ($Title) { $body.title = $Title }
    if ($Subtitle) { $body.subtitle = $Subtitle }
    if ($null -ne $Progress) { $body.progress = $Progress }
    if ($null -ne $Duration) { $body.duration = $Duration }
    Invoke-Island POST /activity $body
}

function Remove-IslandActivity([Parameter(Mandatory)][string]$Id) {
    Invoke-Island DELETE "/activity/$([uri]::EscapeDataString($Id))"
}

function Get-IslandStatus { Invoke-Island GET /status }

Export-ModuleMember -Function Send-IslandNotification, Set-IslandActivity, Remove-IslandActivity, Get-IslandStatus
```

## Usage

```powershell
Import-Module .\DynamicIsland.psm1

Send-IslandNotification -Title 'Build ok' -Icon check -Color '#30D158'
Set-IslandActivity -Id backup -Title 'Backing up' -Icon sync -Progress 0.3
Remove-IslandActivity -Id backup
Get-IslandStatus
```

| Function | Route |
| --- | --- |
| `Send-IslandNotification -Title [-Subtitle] [-Icon] [-Color] [-Duration] [-Action]` | `POST /notify` |
| `Set-IslandActivity -Id [-Title] [-Subtitle] [-Icon] [-Color] [-Progress] [-Duration] [-Priority]` | `POST /activity` |
| `Remove-IslandActivity -Id` | `DELETE /activity/{id}` |
| `Get-IslandStatus` | `GET /status` |

Each returns the API's answer as an object. Pipe to `Out-Null` in loops to keep the console quiet.

## Demo

A tour of notifications, a progress bar and a countdown. Save next to the module as `demo.ps1` and run it with the island open:

```powershell
powershell -ExecutionPolicy Bypass -File .\demo.ps1
```

```powershell
Import-Module (Join-Path $PSScriptRoot 'DynamicIsland.psm1') -Force

Send-IslandNotification -Title 'New message' -Subtitle 'Ana: shall we try the island tonight?' -Icon chat -Color '#30D158'
Start-Sleep 6

# A live activity with progress, like a download.
foreach ($i in 0..20) {
    Set-IslandActivity -Id demo-download -Title 'Downloading project.zip' -Icon download -Color '#0A84FF' -Progress ($i / 20) | Out-Null
    Start-Sleep -Milliseconds 250
}
Set-IslandActivity -Id demo-download -Title 'Download complete' -Subtitle 'project.zip (24 MB)' -Icon check -Color '#30D158' -Duration 4 | Out-Null
Start-Sleep 5

# A countdown timer.
$end = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $end) {
    $left = [math]::Ceiling(($end - (Get-Date)).TotalSeconds)
    Set-IslandActivity -Id demo-timer -Title "Timer: 00:$('{0:D2}' -f [int]$left)" -Icon timer -Color '#FF9F0A' -Progress (1 - $left / 10) | Out-Null
    Start-Sleep -Milliseconds 500
}
Remove-IslandActivity -Id demo-timer | Out-Null
Send-IslandNotification -Title 'Time is up!' -Icon timer -Color '#FF9F0A' -Duration 4 | Out-Null
```
