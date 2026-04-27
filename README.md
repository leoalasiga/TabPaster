# Page Field Mapper

Chrome extension MVP for extracting visible text fields from page A, mapping them to form fields on page B, and pasting values with one click.

## Load The Extension

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select `/home/leoal/project/tools`

## Basic Workflow

1. Open page A and click the extension icon
2. Click `Start Extracting`
3. Click the fields you want on page A
4. Re-open the popup and rename fields if needed
5. Open page B
6. Click `Scan Page B`
7. Map each source field to a target field
8. Save the template if you want to reuse it
9. Click `Paste Into Page B`

## Supported Target Controls

- `input[type=text|email|tel|number|search]`
- `textarea`
- `select`
- `input[type=date]`
- `input[type=checkbox]`
- `input[type=radio]`

Custom searchable dropdowns are not fully supported in this MVP.

## Local Verification

This workspace includes a local Linux Node runtime at `/home/leoal/project/tools/.local/node` so tests can run inside WSL without relying on the Windows npm path.

Run:

```bash
PATH="/home/leoal/project/tools/.local/node/bin:$PATH" npm test
```
