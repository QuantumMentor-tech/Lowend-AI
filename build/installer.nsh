; Custom NSIS hooks for Lowend AI Video (per-user install, no elevation).
; Offers to keep or remove user data and downloaded AI models on uninstall.

!macro customUnInstall
  IfSilent _lowend_keep_data
  MessageBox MB_YESNO|MB_ICONQUESTION \
    "Do you also want to remove your user data, projects, and downloaded AI models?$\r$\n$\r$\nSelect YES to delete $LOCALAPPDATA\Lowend AI Video and $APPDATA\lowend-ai-app, or NO to keep them." \
    IDNO _lowend_keep_data
  RMDir /r "$LOCALAPPDATA\Lowend AI Video"
  RMDir /r "$APPDATA\lowend-ai-app"
  _lowend_keep_data:
!macroend
