Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = scriptDir

' Path to the PowerShell launcher in the same folder
ps1 = scriptDir & "\bin\UniStream.ps1"

' Run PowerShell hidden
cmd = "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """"
WshShell.Run cmd, 0, False
