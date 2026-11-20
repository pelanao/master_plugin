# Automated behaviour tests in Obsidian: links

Found 2026-11-20. Not checked against this project's dependency rules yet.

## End-to-end (drives a real Obsidian)

- WDIO Obsidian Service, WebdriverIO docs: https://webdriver.io/docs/wdio-obsidian-service
- WDIO Obsidian Service, project docs: https://jesse-r-s-hines.github.io/wdio-obsidian-service/wdio-obsidian-service/README.html
- Obsidian launcher, which downloads and sandboxes Obsidian versions: https://jesse-r-s-hines.github.io/wdio-obsidian-service/obsidian-launcher/README.html
- Changelog: https://jesse-r-s-hines.github.io/wdio-obsidian-service/CHANGELOG.html
- npm package: https://www.npmjs.com/package/wdio-obsidian-service
- Forum announcement: https://forum.obsidian.md/t/package-for-end-to-end-testing-obsidian-plugins/98645
- Guide, Obsidian plugins E2E testing with WebdriverIO: https://gavvvr.github.io/posts/Obsidian-plugins-E2E-testing-with-WebdriverIO
- Forum, E2E testing of plugins with WebdriverIO: https://forum.obsidian.md/t/e2e-testing-of-plugins-with-webdriverio/107493
- One developer's setup log, with pitfalls such as pinning mocha 10: https://cybersader.github.io/obsidian-folder-tag-sync/agent-context/zz-log/2026-04-24-wdio-obsidian-service-setup/
- obsidian-integration-testing, which runs tests inside a real Obsidian on desktop or Android: https://forum.obsidian.md/t/obsidian-integration-testing-run-your-plugins-tests-in-a-real-obsidian-on-any-version-desktop-or-android/121687
- Forum, standard approach for end-to-end tests: https://forum.obsidian.md/t/standard-approach-for-writing-automated-end-to-end-tests-for-plugins/31535
- Forum, test cases against a running Obsidian: https://forum.obsidian.md/t/for-plugin-developers-write-test-cases-that-interact-with-a-running-obsidian-instance/16574

## Unit tests (mocked `obsidian` module)

- Obsidian Hub, how to add automated tests to your plugin: https://publish.obsidian.md/hub/04+-+Guides%2C+Workflows%2C+%26+Courses/Guides/How+to+add+automated+tests+to+your+plugin
- Obsidian Hub, how to test plugin code that uses Obsidian APIs: https://publish.obsidian.md/hub/04+-+Guides%2C+Workflows%2C+%26+Courses/Guides/How+to+test+plugin+code+that+uses+Obsidian+APIs
- Obsidian Hub, plugin testing for developers (talk): https://publish.obsidian.md/hub/04+-+Guides%2C+Workflows%2C+%26+Courses/Community+Talks/Plugin+Testing+for+Developers
- Obsidian Hub, examples of Jest-based plugin tests: https://publish.obsidian.md/hub/04+-+Guides%2C+Workflows%2C+%26+Courses/Guides/How+to+find+examples+of+Jest-based+plugin+tests
- jest-environment-obsidian: https://www.npmjs.com/package/jest-environment-obsidian
- Challenges when testing plugins: https://moritzjung.dev/obsidian-collection/plugin-dev/testing/challengeswhentestingplugins
