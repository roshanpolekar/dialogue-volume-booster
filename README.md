Tab Volume Leveler - Chrome MV3 extension
----------------------------------------

What it does:
- Uses the Web Audio API to attach a DynamicsCompressorNode to each page audio/video element.
- Provides a popup UI to tweak compressor parameters and output gain.

Limitations:
- DRM-protected players (Netflix, Prime Video, many proprietary players) block this extension from accessing audio.
- Some pages re-create media elements frequently; performance depends on the device.

Install for testing:
1) Save the unpacked folder and go to chrome://extensions
2) Enable Developer mode
3) Click Load unpacked and choose this folder
4) Open a page with video/audio, open the popup and toggle/adjust.

License: MIT
