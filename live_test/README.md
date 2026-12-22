# live_test: dummy customer dashboard generator

This tool generates a self-contained HTML customer dashboard filled with fictional, seeded data. It needs Node 18 or later and has no dependencies.

```bash
node live_test/generate-dashboard.mjs                      # writes live_test/dashboard.html (40 customers, seed 7)
node live_test/generate-dashboard.mjs --customers 120 --seed 42 --out /tmp/dash.html
node --test live_test/generate-dashboard.test.mjs          # run the tests
```

The dashboard contains:
- KPI tiles for total customers, MRR, average health score and open tickets
- Bar charts of MRR by plan and of new customers by signup month
- A customer table with search and a status filter

Every name, company and email (`@example.com`) is made up. The same seed always produces the same data.
