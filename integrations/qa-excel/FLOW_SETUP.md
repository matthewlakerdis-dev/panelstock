# Activate automatic QA colouring

The Office Script updates panel-ID colours in the existing workbook through Excel Online (Business). It supports an `.xlsm` workbook in SharePoint or OneDrive for Business and runs while the file is closed. The script receives a project-specific QA snapshot from PanelStock.

`flow-template.json` is a workflow-definition reference. It has been checked locally for action order, connector operation names, parameters and concurrency. It has **not** been imported or executed in the Microsoft tenant. Create the flow in the Power Automate designer using the steps below. The designer creates the tenant-specific connection references and resolves the workbook and script IDs.

## Required access

Use a Microsoft 365 business account with Office Scripts and Power Automate access, permission to edit the target workbook, and access to the OneDrive account that will hold the small feed cache. Save the Office Script under that account's default script location so **Run script** can select it.

## Set up each project

1. In PanelStock, save that project's exact workbook URL and obtain its private QA feed URL. Keep the project name from PanelStock as the **Expected project** value. The workbook's filename can use a different title.
2. Open the workbook in Excel on the web. In **Automate → New Script**, paste `sync-qa-panels.ts` and save it as **PanelStock QA colours**. This creates the saved script selected by Power Automate. It does not run the workbook's VBA macros.
3. Create a folder named **PanelStock-QA-Sync** in the flow owner's OneDrive for Business. Give this project's feed cache a distinct filename, such as `project-example.json`.
4. In Power Automate, create a **Scheduled cloud flow** repeating every **5 minutes**. Open the recurrence trigger's settings, enable concurrency control and set **Degree of parallelism** to **1**.
5. Add **OneDrive for Business → Upload file from URL**. Set **Source URL** to the private PanelStock QA feed URL, **Destination File Path** to the project's cache path and **Overwrite** to **Yes**. Enable **Secure inputs** and **Secure outputs** in this action's settings.
6. Add **OneDrive for Business → Get file content using path**. Use the same cache path and set **Infer Content Type** to **No**. Enable **Secure inputs** and **Secure outputs**. Keep the default successful-only dependency on the download step so an unsuccessful refresh cannot reuse the previous cache.
7. Add **Excel Online (Business) → Run script**. Choose the target SharePoint site or OneDrive location, the correct document library, the exact `.xlsm` workbook and the saved **PanelStock QA colours** script. The `.xlsm` file can be chosen through this action's file picker.
8. For the script's **qaJson** argument, enter this expression, replacing `Read_QA_feed` with the internal action name shown in the designer if it differs.

   ```text
   base64ToString(body('Read_QA_feed')?['$content'])
   ```

   Set **expectedProject** to the exact PanelStock project name from step 1. Enable **Secure inputs** for this action. Set its **Retry policy** to **None** so a timeout is reported promptly; the next five-minute scheduled run downloads a fresh snapshot and tries again. The script's counts/result can remain visible in run history for verification.
9. Save the flow. Run the first test against a copy of the workbook and verify a known approved panel, a pending panel and a failed/reset panel against PanelStock. Check the script result and the existing manual status colours. Then select the project workbook as the flow's target and enable the schedule.

A separate flow uses each project's feed URL, cache path, expected project and selected workbook. The same saved script and Microsoft connections can be reused where the account has access. If a workbook is moved to another document library or replaced by a different file, update the flow's selected workbook. Each project can have a different folder or SharePoint site.

## Runtime behaviour

- The schedule polls for current QA status every five minutes. A failure in either feed action stops the run before the workbook action. The next scheduled run tries again.
- The Office Script validates the snapshot and workbook mapping before updating its own QA formatting. A wrong project or invalid snapshot fails the run.
- Review failed runs in Power Automate. A locked or unavailable workbook must be allowed to retry after the conflicting edit finishes. Microsoft advises avoiding simultaneous writes to one workbook from different clients.
- A single synchronous Office Script call has a 120-second timeout. A much longer action duration may include waits between connector retries. If a test stalls, cancel it, pause the schedule, check the action's latest error, and confirm **Run script → Settings → Retry policy → None** before another test. Close Excel editing sessions before testing the workbook copy. The script caches worksheet data outside panel loops and explicitly recalculates only its QA helper cells.
- The cache file contains project panel IDs and QA status. Restrict its folder to the flow account and authorised project staff. The private feed URL is a read-only credential and should stay in the secured flow configuration.
- Access to the SharePoint file alone does not create or enable a Power Automate flow. Microsoft connections, the saved script and a successful tenant test are required for activation.

## Updating the saved script

Downloading a newer PanelStock setup does not replace the script already saved in Microsoft. Open **PanelStock QA colours** in Excel's **Automate** editor, replace its entire code with the latest `sync-qa-panels.ts`, and save the existing script. Its `qaJson` and `expectedProject` parameters remain the same, so the flow can continue selecting that script. Test the updated script against the workbook copy before using the live workbook.

If a flow reports **Aliasing or assignment of Office Scripts APIs is not allowed**, **Invalid array length**, **filterAsync is not a function**, or **setRanges is not a function**, update the saved script using the latest setup. The corrected version keeps Excel API objects out of plain planning records, materializes Set/Map iterators, uses explicit loops for Excel API collections and creates formatting directly on its range areas through the classic API. Local API/type and regression checks do not replace a successful run in Microsoft.

## Microsoft references

- [Macro-enabled workbooks in Power Automate](https://learn.microsoft.com/en-us/office/dev/scripts/develop/macros-power-automate)
- [Office Scripts and Power Automate](https://learn.microsoft.com/en-us/office/dev/scripts/develop/power-automate-integration)
- [OneDrive for Business connector, including Upload file from URL](https://learn.microsoft.com/en-us/connectors/onedriveforbusiness/)
- [Excel Online (Business) connector and Run script](https://learn.microsoft.com/en-us/connectors/excelonlinebusiness/)
- [Office Scripts platform limits, including external API calls in flows](https://learn.microsoft.com/en-us/office/dev/scripts/testing/platform-limits)
