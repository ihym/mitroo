# Security

Report a vulnerability
[privately on GitHub](https://github.com/ihym/mitroo/security/advisories/new),
not in a public issue. Say what someone could do with it and how to reproduce
it, without real people's data. Fixes go into the latest version only.

mitroo runs on your own machine, or as a hosted server without keys. Reports that
matter most are about:

- the HTTP server being reachable from another machine or a web page
- a GEMI key, the cache with its company records, or a copy of GEMI leaking
- a register's document making mitroo or the widget do something it should not
