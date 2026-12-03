param([Parameter(Mandatory)][int]$X, [Parameter(Mandatory)][int]$Y)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System.Runtime.InteropServices;
public static class IslandQaPointer {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, nuint extra);
}
'@
if (-not [IslandQaPointer]::SetCursorPos($X, $Y)) { throw 'Cannot position the native Windows cursor' }
Start-Sleep -Milliseconds 150
[IslandQaPointer]::mouse_event(2, 0, 0, 0, 0)
[IslandQaPointer]::mouse_event(4, 0, 0, 0, 0)
