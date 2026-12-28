!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Remotia"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Remotia"
    ; The camera registers itself for this user when Remotia starts.
    DeleteRegKey HKCU "Software\Classes\CLSID\{CE7A52C9-10F1-43ED-B25A-EB1805FDFC17}"
    DeleteRegKey HKCU "Software\Classes\CLSID\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\Instance\Remotia Camera"
  ${endIf}
!macroend
