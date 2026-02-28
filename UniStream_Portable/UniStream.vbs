' ============================================================================
' UniStream Portable Launcher (VBScript) - SILENT VERSION
' ============================================================================

Option Explicit

Dim WshShell, fso, scriptDir, ps1Path, psExe, commandLine, logFile

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
ps1Path = fso.BuildPath(scriptDir & "\bin", "UniStream.ps1")
logFile = fso.BuildPath(WshShell.ExpandEnvironmentStrings("%TEMP%"), "unistream_portable_vbs.log")

Sub LogMessage(message)
    On Error Resume Next
    Dim objFile, timestamp
    timestamp = FormatDateTime(Now(), vbGeneralDate)
    Set objFile = fso.OpenTextFile(logFile, 8, True)
    objFile.WriteLine "[" & timestamp & "] " & message
    objFile.Close()
    On Error Goto 0
End Sub

' Main execution
LogMessage "========================================"
LogMessage "UniStream VBS Launcher Started (Silent Mode)"

' Find PowerShell executable
psExe = FindPowerShell()
If psExe = "" Then
    LogMessage "ERROR: PowerShell not found"
    WScript.Quit 1
End If

' Validate PS1 path
If Not fso.FileExists(ps1Path) Then
    LogMessage "ERROR: PS1 missing at " & ps1Path
    WScript.Quit 1
End If

' BUILD THE HIDDEN COMMAND
' We use -WindowStyle Hidden for PS and '0' in WshShell.Run for VBS
commandLine = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1Path & """"

LogMessage "Executing Silently: " & commandLine

' 0 = Hide the window
' True = Wait for the script to finish before closing VBS
WshShell.Run commandLine, 0, True

LogMessage "PowerShell process completed. Exiting."
LogMessage "========================================"
WScript.Quit 0

' ============================================================================
' HELPER FUNCTIONS
' ============================================================================

Function FindPowerShell()
    Dim commonPaths, i
    commonPaths = Array( _
        "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe", _
        "C:\Program Files\PowerShell\7\pwsh.exe" _
    )
    For i = LBound(commonPaths) To UBound(commonPaths)
        If fso.FileExists(commonPaths(i)) Then
            FindPowerShell = commonPaths(i)
            Exit Function
        End If
    Next
    FindPowerShell = "powershell.exe" ' Fallback to PATH
End Function