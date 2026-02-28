Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
Set fso = CreateObject("Scripting.FileSystemObject")
ps1 = "UniStream.ps1"
If Not fso.FileExists(ps1) Then
    ps1 = "bin\\UniStream.ps1"
End If
cmd = "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & ps1 & """"
WshShell.Run cmd, 0, False
