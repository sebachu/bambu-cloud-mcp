# X2D local print submission on Apple Silicon

The networking plugin returned `-26` (`BAMBU_NETWORK_SIGNED_ERROR`) from
`start_local_print_with_record` on both submission tests below. Neither
confirmed a job start. The helper stopped on rejection without retrying
or falling back to cloud submission.

This was an experimental MCP helper with its own client identity on macOS
27.3, Bambu Studio 02.09.02.65 and networking plugin 02.09.02.50. The X2D
remained in normal cloud mode. The tests used the local delivery route
with a cloud record, distinct from the H2S cloud `start_print` report in
[Compatibility](compatibility.md). These results apply to this helper and
version combination.

## What the checks established

- **Account.** With the same signed-in profile, the account check returned
  HTTP 200 with `bambu_network_init_log` immediately after
  `bambu_network_set_config_dir`, 401 with that initialisation omitted, then
  200 when restored. A local login flag alone was insufficient to verify
  the online session.
- **Device and storage.** The helper received a printer report and confirmed
  device certificate installation. The eMMC transfer tunnel returned zero.
  Earlier tests had returned `-2130` during FTP transfer. The two tests below
  returned no transfer progress callbacks, so a completed upload and a fix
  for the earlier transfer error remain unverified.
- **Slice.** The CLI produced a renderable X2D slice with a blank
  `printer_model_id`. A Studio GUI control contained `N6`. The submission
  tests used the same unedited CLI output. The effect of that field on
  submission was not isolated. See [Studio issue 12870](https://github.com/bambulab/BambuStudio/issues/12870).

## Signing comparison

Both helper builds passed `codesign --verify --strict`. Only the helper
signature changed in a separate account-only control at the same path
with the same identifier. Explicit ad hoc signing cleared the Apple
Security events in that control. The live results were as follows.

| Helper signature | Apple `-67062` events in the live process | Plugin return |
| --- | ---: | ---: |
| Linker-generated ad hoc | 2 | `-26` |
| Explicit ad hoc | 0 | `-26` |

For a local comparison, inspect `codesign --display --verbose=4` on the
helper and look for `linker-signed` in the flags. Count events for the
submission process separately from its preflight process. macOS also
logged `amfid` code `-423` for the explicitly signed helper at preflight
and for successful account and certificate checks. macOS allowed execution.
These events do not identify the plugin's rejection criterion.

## Interpreting the return code

Studio [defines the error](https://github.com/bambulab/BambuStudio/blob/v02.09.02.65/src/slic3r/Utils/bambu_networking.hpp#L41)
and [stops without fallback](https://github.com/bambulab/BambuStudio/blob/v02.09.02.65/src/slic3r/GUI/Jobs/PrintJob.cpp#L742-L749).
Its [local submission wrapper](https://github.com/bambulab/BambuStudio/blob/v02.09.02.65/src/slic3r/Utils/NetworkAgent.cpp#L1245-L1254)
passes the plugin result back to the caller. Studio's
[publisher comparison](https://github.com/bambulab/BambuStudio/blob/v02.09.02.65/src/slic3r/Utils/NetworkAgent.cpp#L273-L291)
runs when loading the library. It does not document how the plugin
authorises a print.

Explicit ad hoc signing alone was insufficient. Whether an independent
Apple Developer ID is accepted or separate vendor approval is required
remains open. A documented way to check an independent client's print
permission without submitting a job would help resolve this.
