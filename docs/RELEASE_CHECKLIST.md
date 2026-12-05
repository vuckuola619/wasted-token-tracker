# Release checklist

This checklist is a gate, not a claim of completed testing. Associate evidence with the exact candidate commit before tagging a stable release.

- [ ] Review and merge the remediation candidate after resolving any remaining findings.
- [ ] Run Node.js tests and package-install smoke tests on supported CI environments.
- [ ] Verify HTTP liveness and authenticated API routes in Docker, plus CLI, MCP, dashboard and supported desktop overlays.
- [ ] Review security rescan findings; document remediation and any justified residual risk.
- [ ] Generate the root npm CycloneDX SBOM and review the published package file list. Audit desktop overlay dependencies and container base-image packages separately.
- [ ] Record reproducible analytics benchmark results, hardware/runtime and scope. Add representative sanitized ingestion fixtures for end-to-end measurements.
- [ ] Run OpenSSF Scorecard against the public default branch; review individual checks. A score is not a security certification.
- [ ] Verify version consistency across package metadata, CLI/MCP, image labels and release notes.
- [ ] Confirm npm namespace ownership and publication credentials through the maintainer's account. Use a least-privilege publishing method; never commit credentials.
- [ ] Publish the release only after approval; verify installation in a clean environment.
- [ ] Update documentation with the actual release tag and measured evidence.

## Reproducing evidence

`npm run benchmark` measures the analytics SDK on generated records only. It does not measure file discovery, JSONL parsing, UI rendering or real user workloads. Do not compare timings across dissimilar machines without qualification.

```sh
npm install --package-lock-only --ignore-scripts --offline --no-audit --no-fund
npm sbom --package-lock-only --omit=dev --sbom-format=cyclonedx
npm run test:package
```

The release-evidence workflow stores the root npm SBOM and synthetic benchmark JSON as downloadable artifacts. It does not publish packages or transmit session data.
