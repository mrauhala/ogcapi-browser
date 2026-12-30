# OGC API Browser: User Manual

Version 0.7 · December 2026

OGC API Browser is a web application for exploring OGC API services, building and sending data
requests, and checking how well a service and its responses follow the standards. This manual
describes every part of the application and how to use it.

The application is available at <https://ogcapi-browser.meteo.fi>. Its source code is at
<https://github.com/mrauhala/ogcapi-browser>.

## Contents

1. [Introduction](#1-introduction)
2. [Getting started](#2-getting-started)
3. [The screen](#3-the-screen)
4. [Connecting to an API](#4-connecting-to-an-api)
5. [Exploring an API](#5-exploring-an-api)
6. [Building a request](#6-building-a-request)
7. [The map](#7-the-map)
8. [Reading a response](#8-reading-a-response)
9. [Checks and validation](#9-checks-and-validation)
10. [Sharing and copying](#10-sharing-and-copying)
11. [Keyboard shortcuts](#11-keyboard-shortcuts)
12. [Troubleshooting](#12-troubleshooting)
13. [Appendix A: Standards and versions](#appendix-a-standards-and-versions)
14. [Appendix B: Glossary](#appendix-b-glossary)

## 1. Introduction

### 1.1 What the application does

OGC API Browser connects to a service that implements one or more OGC API standards. With it you
can:

- Browse the service's landing page, conformance classes, OpenAPI document and collections.
- Build a data request in a form, with the geometry drawn on a map. The request URL is built as you
  fill in the form, and you can also edit the URL directly.
- Send the request and read the response as a picture of grid cells, a chart, a profile, a table, an
  image or text. Download a binary response as a file.
- Check the response against the standards: the data format, the data itself, and what the request
  and the collection said it would be.
- Validate the service against the OGC JSON schemas and its OpenAPI document.
- Share a link that reopens a request, or copy it as a URL or a `curl` command.

### 1.2 Who it is for

- **API developers** who test their own OGC API service: its metadata, its responses and how its
  data looks. The checks say what is wrong, why, and which section of which standard says so.
- **Data users** who want to see what a service offers, get data from it and see that data before
  writing code against the service.

### 1.3 Supported standards

| Standard | What the application does with it |
|---|---|
| OGC API – Environmental Data Retrieval (EDR) 1.0, 1.1, 1.2 | All query types: position, radius, area, cube, trajectory, corridor, items, locations and instances. Responses in CoverageJSON and GeoJSON are read and checked. |
| OGC API – Features Part 1 and 2 | Collections, items and single items, shown as tables and on the map. |
| OGC API – Records | Catalogue records, as for Features items. |
| STAC (SpatioTemporal Asset Catalog) | Collections and items, as for Features items. |
| OGC API – Maps 1.0 | Map requests with every parameter the standard defines, map layers on the map and animated series. Map responses are checked. |
| OGC API – Common Part 1 and 2 | Landing page, conformance and collections, validated against the schemas. |

See [Appendix A](#appendix-a-standards-and-versions) for versions and schemas.

### 1.4 Where to run it

The application is a set of static files. It has no server-side part, and your browser sends every
request straight to the API.

- **Online:** <https://ogcapi-browser.meteo.fi>, also at <https://mrauhala.github.io/ogcapi-browser/>.
- **With npx** (requires Node.js):

  ```bash
  npx ogcapi-browser              # http://localhost:3000
  npx ogcapi-browser --port 8080
  ```

- **With Docker:**

  ```bash
  docker run --rm -p 8080:8080 ghcr.io/mrauhala/ogcapi-browser:latest   # http://localhost:8080
  ```

All three serve the same files. Neither npx nor Docker proxies requests.

### 1.5 Requirements

- A current desktop or mobile browser: Chrome, Edge, Firefox or Safari.
- The API must allow cross-origin requests (CORS). See [4.4](#44-local-and-private-apis).
- Settings, custom services and their credentials are kept in your browser's local storage. They are
  never sent anywhere but to the API they belong to.

### 1.6 Conventions in this manual

- **Bold** marks a label shown in the application, such as a button or a heading.
- `Monospace` marks a parameter name, a value or a key, such as `parameter-name` or `Esc`.
- `Cmd` is the Command key on a Mac; on other systems use `Ctrl` in its place.
- A *finding* is one result of a check: an error, an issue, a note or a pass.

## 2. Getting started

This walkthrough gets a temperature time series for Helsinki from MeteoCore's ECMWF forecast.

1. Open <https://ogcapi-browser.meteo.fi>. The application loads FMI Open Data, its default
   service, and shows its collections in the API pane on the left.
2. In **OGC API Service**, choose **MeteoCore EDR**. The collections of that API are listed.
3. Click the collection **ECMWF IFS Global Forecast (0.25 deg) — Pressure levels**. The Request pane
   replaces the API pane, and the map zooms to the collection's extent.
4. Under **Query**, press **position**. The Map pane opens, and the fields of a position query
   appear.
5. Click Helsinki on the map. The **Position** field shows `POINT(24.940 60.170)` or near it.
6. Under **Parameters**, pick `t` (temperature). Under **Levels**, pick `850`.
7. Check the line under the query row. It reads **✓ Nothing missing** when the request is complete.
   The request URL at the top of the window now holds every value you chose.
8. Press **Send** or `Cmd+Enter`. The Response pane opens. Its **Data** tab shows a chart of the
   temperature over time.
9. Open the **Checks** tab to see what the application checked in the response.

To come back to this request later, press **Share** and keep the link.

## 3. The screen

### 3.1 Overview

![The application with an area query on MeteoCore: the Request pane on the left, the map in the middle with the area and the response's cells, and the Response pane on the right with the cells as a picture](images/manual/window.webp)

*Figure 1. An area query on MeteoCore: the Request pane, the map and the Response pane.*

The window has, from top to bottom:

1. The **top bar**: pane buttons, title, breadcrumb, search, validation, layers and settings.
2. The **request bar**: the request URL, **Send**, **Copy as** and **Share**.
3. The **panes**: API or Request on the left, Map in the middle and Response on the right.

### 3.2 Top bar

| Element | Description |
|---|---|
| Pane buttons | Four buttons that show or hide the **API**, **Request**, **Map** and **Response** panes. A pressed button is an open pane. The tooltip gives the key: `A`, `B`, `M`, `R`. |
| **OGC API Browser** | The title. |
| Breadcrumb | The service name and the open collection. Shown on wide screens only. |
| **Search...** | Opens search. Key `/`. See [5.6](#56-search). |
| Validation shield | The result of the service validation. A badge counts the problems found. Key `V`. See [9.5](#95-validating-the-service). |
| Layers | Opens the layer manager. A badge counts the layers. Key `L`. See [7.6](#76-layer-manager). |
| Settings (gear) | Opens the settings drawer. Key `S`. See [4.3](#43-custom-services-and-authentication). |

### 3.3 Request bar

The request bar holds the request that **Send** sends. Its method is always `GET`.

- **Request URL:** the URL that the form builds. You can edit it. Parameter names are coloured. While
  the field has focus it grows to up to six lines. See [6.9](#69-the-request-url-and-the-form).
- **Send:** sends the request. The button turns orange, with a count, when the form has errors or
  missing values; it still sends. See [6.10](#610-validation-while-you-build).
- **Copy as:** copies the request as a **URL** or a **curl command**.
- **Share:** copies a link that reopens the request in the application.
- With the Response pane closed, a button after these shows the last response's status, time and
  size. Click it to open the Response pane. While a request waits for its response, the button
  counts the seconds, such as **Waiting… 12 s**, and **Cancel** beside it stops the request. The
  button then says **Cancelled**.

A URL that does not start with `http://` or `https://` is shown in red, and **Send**, **Copy as** and
**Share** are disabled.

### 3.4 Panes

| Pane | Contents |
|---|---|
| API | The service, its resources, its validation and its collections. |
| Request | The open collection and the form for its request. |
| Map | The collection's extent, locations, the request's geometry, layers and data. |
| Response | The last response, in tabs. |

The API and Request panes share the left side, and only one of them is shown at a time. Opening a
collection shows the Request pane; **All collections** goes back to the API pane.

To show or hide a pane, press its button in the top bar or its key. The last open pane cannot be
closed. When the window is too narrow for three panes, opening a third closes another.

To resize a pane, drag the divider at its edge, or focus the divider and press `←` or `→`. The
widths are kept for your next visit.

### 3.5 On a phone

<img src="images/manual/phone.webp" alt="The application on a phone: the request URL at the top, the Request pane with the position query, and the bottom bar with the pane buttons and Send" width="300">

*Figure 2. A position query on a phone.*

On a screen narrower than 900 pixels, one pane fills the screen at a time.

- The pane buttons and **Send** are in a bar at the bottom.
- Pressing the button of the pane that is showing goes back: from Request, Response or API to the
  map, and from the map to the Request pane, or to the API pane when no collection is open. With a
  collection open, the API button goes to the Request pane.
- Search is an icon in the top bar, and opens full screen.
- The **Map** button beside a geometry field goes to the map to draw.
- When **Send** has problems to report, a tap opens a list of them with **Send anyway**.

## 4. Connecting to an API

### 4.1 Built-in services

**OGC API Service** in the API pane lists the built-in services, grouped by type. Choose one to load
it.

| Type | Services |
|---|---|
| EDR | DMI Forecast, DWD NWP (Beta), FMI Open Data (the default), IMO Climate API, Instituto Hidrográfico (PT), Met Office Labs, Meteogate Climate Observations, Meteogate Observations, Meteogate Weather Radar, MeteoCore EDR, SWIM IBL, SWIM MET Norway, SWIM SMHI |
| Features | MSC GeoMet |
| Records | WMO GDC WIS2 Canada, WMO GDC WIS2 China, WMO GDC WIS2 Germany |
| STAC | Copernicus Dataspace, MET Norway Radar, Swiss Federal Spatial Data |
| Maps | MeteoCore |

### 4.2 Any URL

To load any other API, type its landing page URL in **API URL** and press `Enter`. Typing alone loads
nothing. `Enter` and **Reload** load the URL, or load the current API again and run its checks again.

The URL can also be any request URL: paste it in the request bar and press **Send**. The application
loads the request's API and collection first. See [6.9](#69-the-request-url-and-the-form).

### 4.3 Custom services and authentication

<img src="images/manual/custom-service.webp" alt="The Add Custom Service dialog with the API Key method chosen" width="420">

*Figure 3. A custom service that sends an API key.*

A custom service is a service you add yourself, with or without credentials. Custom services are
listed in the settings drawer.

<img src="images/manual/settings.webp" alt="The settings drawer: the mode, two custom services with edit and delete buttons, and the footer links" width="220">

*Figure 4. The settings drawer with two custom services.*

To add one:

1. Open **Settings** (gear button, or `S`).
2. Under **SERVICES**, press **+**.
3. Fill in **Service Name** and **Service URL**, a full URL that starts with `http://` or `https://`.
   **Service Type** is optional; it groups the service in the service list.
4. Choose an **Authentication Method** and fill in its fields.
5. Press **Add**. The service is added and loaded. **Add** stays off until there's a name and a URL
   the app can send to.

To change or delete a custom service, use its edit and delete buttons in the settings drawer.
Delete has no confirmation.

| Method | Fields | Sent as |
|---|---|---|
| None | | Nothing. |
| HTTP Basic Auth | **Username**, **Password** | `Authorization: Basic …` |
| Bearer Token | **Bearer Token** | `Authorization: Bearer <token>` |
| API Key (Query Parameter) | **API Key**, **Query Parameter Name** (default `api-key`) | `?<name>=<key>`, added to the URL when the request is sent |
| Custom Authorization Header | **Authorization Header Value** | `Authorization: <value>` |

Credentials are sent with every request to the service: one with the service URL's scheme, host and
port, and with its path or a path below it. That covers the landing page, conformance, collections,
the OpenAPI document, search and **Send**. For `https://example.com/edr` it is
`https://example.com/edr` and `https://example.com/edr/…`, but not `http://example.com/edr` or
`https://example.com/edr-test`. A service URL with no path covers its whole host.

A service saved earlier with a URL that doesn't start with `http://` or `https://` gets no
credentials sent. The settings drawer says so under its URL; edit the service to fix the URL.

> **Note:** Credentials are stored as plain text in your browser's local storage, under the key
> `customServices`. Anyone with access to your browser profile can read them. Use credentials with
> limited rights, and delete the service when you no longer need it.

Credentials are never put in the request URL shown, in **Copy as URL**, or in a **Share** link. A
copied `curl` command holds placeholders, such as `YOUR_API_KEY` or `Bearer YOUR_TOKEN`, in their
place. A key that you type into the URL yourself stays in it.

The settings drawer also has the **MODE** setting: **Light**, **System** (follows the operating
system) or **Dark** (the default). At the bottom, the **Help** section has **User manual**, which opens
this manual in a new tab, and **Keyboard shortcuts**, which closes the drawer and opens the list of
shortcuts (the same list as the `?` key). Its footer links to the source code, to **Report an issue** and to
the release notes of the version.

### 4.4 Local and private APIs

You can use an API on `localhost`, on an intranet or behind a VPN from the online application, as
long as your browser can reach it. The browser's own rules apply:

- **CORS:** the API must send an `Access-Control-Allow-Origin` header that allows the application's
  address (or `*`). With authentication, it must also allow the header the credentials travel in, in
  `Access-Control-Allow-Headers`. This also applies to the application on `localhost:3000`, which is
  a different origin from the API.
- **HTTPS:** the online application is served over HTTPS, and browsers block requests to plain
  `http://` APIs from it, with two exceptions:
  - `http://localhost` and `http://127.0.0.1`, in Chrome, Edge and Firefox. Safari blocks them.
  - In Chrome, a private IP address, such as `http://192.168.1.10`, or a `.local` name.

  For any other `http://` API, run the application with npx or Docker on `http://localhost`.
- **Local network permission:** Chrome asks for permission the first time the page connects to
  `localhost` or a private address. Allow it. If you blocked it, change it from the icon left of the
  address bar.

### 4.5 Loading an API

When an API loads, the application:

1. Gets the landing page, with `f=json` added if the URL has no `f`.
2. Follows the landing page's `data` and `conformance` links, and gets both.
3. Picks the JSON schemas from the declared conformance classes and validates the three responses.
4. Gets the OpenAPI document (`service-desc` link), and validates it when the application is idle.

Loading another API, or loading the same one again with **Reload**, clears the previous one's open
collection, form, drawn geometry, GeoJSON layers, validation results and the response shown in the
Response pane. Layers added from a Maps collection stay on the map until you remove them in the layer
manager.

If a request fails, the application keeps what it got and reports the failure in the API's checks
([9.5](#95-validating-the-service)). A failed landing page or collections request is also reported
where the collections list would be, in the same words. For the landing page:

| Failure | Reported as |
|---|---|
| The API does not allow cross-origin requests | **CORS error**, an issue |
| No connection | **Connection failed**, a note. A browser cannot tell a CORS failure from a server that is down, and the cause may be your network or the address. |
| HTTP 404 | **Not found**, an error |
| HTTP 401 or 403 | **Authentication error**, a note: check the service's credentials |
| Any other failure | **Error**, an error, with the message |

A failure of the collections request is reported the same way, with titles such as **Collections
CORS error**, **Collections not found** and **Collections unreachable**. Once the landing page has
answered, a link that gets no connection is the server's to fix: an issue, not a note. A collections
response without a `collections` array is reported as **No collections list**.

A failed conformance request (**Conformance CORS error**, **Conformance not found**, **Conformance
unreachable**) does not stop the load: the collections are still listed.

## 5. Exploring an API

### 5.1 The API pane

<img src="images/manual/api-pane.webp" alt="The API pane for MeteoCore EDR: the service selector, the resource strip, the landing page information, conformance classes, service links and the first collections" width="360">

*Figure 5. The API pane for MeteoCore EDR.*

From top to bottom, the API pane has:

1. **OGC API Service**, **API URL**, **Reload** and **View API docs**.
2. The resource strip.
3. The service information: landing page, conformance classes and service links.
4. The collections list.

### 5.2 The resource strip

The strip has a button for each of the API's resources: **Landing page**, **Conformance**,
**OpenAPI** and **Collections**. Each shows:

- the resource's path under the API root;
- the HTTP status (green for 2xx, red otherwise), the time taken and the size;
- a count: conformance classes, OpenAPI paths or collections;
- the number of issues found in it, in orange, when there are any. The **Collections** button
  always shows its count, **0 issues** included.

A button can also say **loading**, **checking**, **not linked** (the landing page has no link to it),
**not requested** or **no response**.

Click a button to open the resource's response in the Response pane, with its findings. See
[8](#8-reading-a-response).

### 5.3 Service information

- **Landing page information:** the landing page's title, description and keywords.
- **Conformance Classes (N):** the declared OGC API conformance classes, with readable names. Hover a
  class for its URI. Click a class to read its page in the standard, in a new tab.
- **Service Links (N):** the landing page's links, with their relation, media type and URL.

What was found checking the API, and the schemas it was checked against, are in its checks: the
shield in the top bar ([9.5](#95-validating-the-service)). When the landing page says nothing of
the API, as after a failed load, the service information is left out.

### 5.4 API docs

**View API Docs** is shown when the landing page links an OpenAPI document. It opens the document in
Swagger UI, where you can read every operation, its parameters and its responses.

### 5.5 The collections list

The line above the list says how many collections were found. When the load failed, it says why
instead, in the words the API's checks use, such as **Not found** with the URL that answered 404, or
**No collections list**. Other findings about the landing page, its links, conformance and the
collections are in the checks ([9.5](#95-validating-the-service)).

Each row shows:

1. A status line, when the collection was validated: the causes found in its entry in the collections
   response, its fields' checks among them, such as **2 errors · 1 issue** (red) or **1 issue**
   (orange), or **No faults found** (green), with any notes, such as **No faults found · 1 note**.
   Notes are not issues.
2. The title and the id.
3. Chips for the extent: **Spatial**, **Temporal**, **Vertical** and any other dimension.
4. The description, with a thumbnail if the collection has one.
5. The CRS, time range, vertical range, item type and licence.
6. Up to five keywords.
7. **QUERIES**: a chip for each data query the collection offers.

Once the collections are validated, the left edge of a row is orange when the collection has
issues, and green otherwise.

Click a row to open the collection. The open collection's row has a **Close** button.

`PageDown` and `PageUp` scroll the list while it is shown. Elsewhere they open the next or
previous collection.

### 5.6 Search

<img src="images/manual/search.webp" alt="Search with the text ecmwf: eight matching collections, with the open one marked active" width="504">

*Figure 6. Searching collections.*

Press `/` or click **Search...** to search. The tabs are:

| Tab | Searches | Choosing a result |
|---|---|---|
| **Services** | The built-in and custom services | Loads the service. |
| **Collections** | The API's collections, by title, description, keywords and id. The filter button limits the fields. | Opens the collection. |
| **Locations** | The open collection's EDR locations | Puts the location on the map. |
| **Items** | The open collection's Features items or Records records, 100 at a time, with the server's `q` search | Puts the item on the map. |

On the **Items** tab, the filter button opens **Filter by property** when the collection has
queryables. Pick a property, enter a value and press **Apply**. The filters are sent as `name=value`
parameters, and listed under **Filters**, where **Clear all** removes them. The arrows at the bottom
page through the items.

Use `↑` and `↓` to move, `Enter` to choose, `Tab` to change tabs and `Esc` to close.

## 6. Building a request

### 6.1 The open collection

The Request pane shows the open collection:

- **All collections** goes back to the API pane. The up and down arrows (`PageUp`, `PageDown`) open
  the previous or next collection.
- The status chip, title, id and description. The chip counts the causes found in the collection's
  entry in the collections response, as its row in the list does, such as **3 issues**. Press it to
  open or close **Checks of its entry in /collections**.
- **About:** the collection's CRS, time, levels, item type, licence and keywords.
- The query row and the form.

<img src="images/manual/entry-checks.webp" alt="The checks of KNMI's EV24_oper entry: 3 issues, No title, No description and No keywords, each in 1 place here of 20 collections; its queries in the API definition and its notes, under Notes, folded; and its fields, ticks for 9 and an issue icon for title, description and keywords" width="335">

*Figure 7. The checks of a collection's entry in `/collections`.*

**Checks of its entry in /collections** shows what the checks found in the collection's entry in
the collections response, which was checked when the API loaded:

- The causes with a place in this entry, errors first, then issues. Each says how many of its places
  are in this entry and how many there are in all, such as **4 places here · 131 in 22 collections**,
  or **1 place here · 20 collections** where each collection has one. A row opens as in the checks
  ([9.5](#95-validating-the-service)), with this collection first among its collections, its places
  here, and **Open in Raw** at them. **Show all N places** lists every place, in this entry and the
  others.
- **Its queries in the API definition**, folded: the causes in the API definition about this
  collection's queries. They are said apart, and not counted in the chip.
- Its notes, folded under **Notes** and their number, such as **1 note**.
- **The collection's fields**, folded, with how many failed and passed in the heading, such as **3
  issues · 9 passed**: a line for each field, named as the JSON spells it, such as `description`,
  `extent.spatial`, `extent.temporal` or `links[rel=items]` for a link by its relation. A tick
  marks a field given as the standard the collection is served under asks (EDR, Features, Records or
  Maps), and an icon one that is not. The icon is rated as the cause that counts the field, and that
  cause's row above says what is wrong and cites the rule, with the requirement's letter, such as
  **EDR 1.1 /req/edr/rc-collection-info C, test B.14**. Where a schema found the same member missing
  or wrong, the field is counted once, as the schema's cause. A collection served under none of the
  standards checked says so, and its fields are shown, not checked.
- A line saying that the collection's own document, `/collections/{collectionId}`, is a separate
  request, not checked until it is sent. Send it from the request line to check it
  ([9.2](#92-the-checks-tab)).

### 6.2 Choosing a query

<img src="images/manual/query-chooser.webp" alt="The Request pane with no query chosen: the query row with six queries, and a box listing the collection's parameters, times, levels and formats" width="360">

*Figure 8. A collection with no query chosen.*

The **Query** row has a button for each query the collection offers, written as it is sent in the
path. A Features or Records collection's items link becomes an `items` query, and a Maps collection's
map link a `map` query.

Before you choose, a box lists what the collection says it has: its parameters, its times, its
levels and its output formats.

Press a query to choose it; press it again to unchoose it. The path of the request is shown under
the row. On a desktop, choosing a query that needs a geometry opens the Map pane.

### 6.3 Fields

<img src="images/manual/request-position.webp" alt="The form of a position query: Position, Parameters, Time with its slider, Levels, Output format and More" width="360">

*Figure 9. The fields of a position query.*

Every field has the same layout:

- **The head:** a title in plain words, then the parameter name as sent, such as **Parameters**
  `parameter-name`. On the right: a figure, such as **2 of 13**, and whether the parameter is
  **required**, **required by the API definition** or **optional**.
- **The control:** a text box, toggles or a picker.
- **Hints:** how the collection's metadata gives the values, and how to type one.
- **Left out:** what the server does when you leave the field empty, such as **the server decides
  which times**. Shown only while the field is empty.
- **Findings:** what is missing or wrong in the field, rated as described in
  [6.10](#610-validation-while-you-build).

The form chooses nothing for you. A parameter is sent only when you set it, including the output
format that the metadata marks **default**.

A text box shows the request URL's value. Typing edits the request URL at once; the form and map
follow when you press `Enter` or leave the box, and `Esc` puts back what was there. If the form
cannot read a value, the box says **The form can't read this. It's sent as typed**.

### 6.4 Field reference

| Field | Parameter | Control | Values |
|---|---|---|---|
| Position, Centre, Path, Centre line, Area | `coords` | Text box; drawn on the map | WKT in longitude and latitude: `POINT(lon lat)`, `MULTIPOINT`, `LINESTRING`, `POLYGON` or `MULTIPOLYGON` |
| Box | `bbox` | Text box; **Use the map view**; **Use the collection's extent**; drawn on the map | `west,south,east,north` in degrees |
| Radius | `within`, `within-units` | Number, and a unit from the query's `within_units` | |
| Corridor width | `corridor-width`, `width-units` | Number and unit | |
| Corridor height | `corridor-height`, `height-units` | Number and unit. Shown only when the collection has levels. | |
| Limit | `limit` | Number | A whole number of at least 1 |
| Parameters | `parameter-name` | Picker with search, several at a time | The collection's `parameter_names` |
| Time | `datetime` | Text box and the time control ([6.5](#65-the-time-control)) | One time, `start/end`, `start/..` or `../end` |
| Levels | `z` | Text box and a list of the collection's levels | One level, `1000,850`, `1000/500`, or `R5/100/50` for 5 levels 50 apart from 100 |
| Other dimensions | The dimension's id | Text box and a list of its values | One value, a list, or an interval |
| Output format | `f` | Toggles of the query's or collection's `output_formats` | |
| Coordinate system | `crs` | Toggles, under **More**, when the query has `crs_details` | |

**More** holds the fields that are seldom needed, and **Other parameters**: any parameter that has no
field of its own, as name and value rows. **+ Add a parameter** adds one. A name that has a field of
its own moves to that field. **More** opens by itself when the request has something in it.

When the collection has no time or levels, a note under **Parameters** says so: to send `datetime`
or `z` anyway, add it under **More**.

### 6.5 The time control

<img src="images/manual/time-control.webp" alt="The Time field in Range mode: the start and end, the step buttons, the slider and the quick select buttons" width="444">

*Figure 10. The time control in range mode.*

The time control under **Time** picks a time or a range from the collection's temporal extent.

- **Single** or **Range** chooses one time or a start and an end. **Clear time** removes the time
  from the request.
- The step buttons go to the start, step back, step forward or go to the end (the latest time).
- The slider picks a time. With 250 listed times or fewer it stops at each; otherwise the step
  buttons step by the step you choose.
- In range mode, **Quick Select** offers ranges such as **Last Hour**, **Today**, **Last 7 Days**,
  **This Month** and **Next 24h**. Only the ranges that lie wholly inside the collection's temporal
  extent are offered.
- When the collection's time cannot be placed on a slider, such as with a non-Gregorian calendar,
  date and time pickers are shown in its place.

Times are written in UTC as `YYYY-MM-DDTHH:mm:ssZ`. An open end of a range is written `..`.

### 6.6 Query types

| Query | Required | How to set the geometry |
|---|---|---|
| `position` | `coords` | Click the map; each click adds a point. Several points make a `MULTIPOINT`. |
| `radius` | `coords`, `within`, `within-units` | Click the map for the centre; set the radius in the form, or with the slider on the map card. |
| `area` | `coords` | Click the corners on the map; double-click to finish each polygon. Several polygons make a `MULTIPOLYGON`. |
| `cube` | `bbox` | Click one corner of the box on the map, then the opposite corner; or type the edges. |
| `trajectory` | `coords` | Click points along the path; double-click to finish. |
| `corridor` | `coords`, `corridor-width`, `width-units`, `corridor-height`, `height-units` | As for `trajectory`; then the width and height. |
| `items` | | Optional **Box** and **Limit**. Name an **Item** to get that item only. |
| `locations` | | Pick a **Location**, or leave it empty to list all locations. |
| `instances` | | Pick an **Instance**, then a query on it. |

Notes:

- A point is added only inside the collection's spatial extent.
- Coordinates are written with 3 decimals, and an area's with 2.
- When the collection has no levels, the corridor height field is hidden. EDR requires
  `corridor-height`, so the form reports an error and the request is sent without it.
- Changing between queries of the same kind of geometry keeps the geometry: position and radius,
  trajectory and corridor, cube and items.

**Locations.** A collection with a `locations` query lists its locations under **Location Features**
and on the map. Pick a location in the **Location** field, in the list, on the map or in search. The
request is then for that location's data, with the data fields. With no location picked, the
request lists the locations, and only **Time** is offered, as a filter.

While the list loads, the **Location** field and the collection pane say **Loading locations…**;
once it is in, the field says **N listed**. A list that could not be loaded says why, such as
**Couldn't load the locations: 500 Internal Server Error**, or **no response** where none came. The
collection pane then offers **Try again**.

**Instances.** The **Instance** field lists the collection's instances, such as model runs, latest
first. After you pick one, a second row, **Query on the instance**, offers the instance's own
queries, and the fields describe the instance.

**Items.** **Limit** and **Box** apply to the list. **Time** filters the list only when you tick
**Pick a time to filter items by**. The Request pane has no field for paging; use search's **Items**
tab, or add `offset` under **More**.

### 6.7 Features, Records and STAC

A Features, Records or STAC collection is queried with its items link, as an `items` query. Records
are called *records* in the form. There is no form for STAC search (`/search`).

To filter items by their properties, or to page through them, use search's **Items** tab
([5.6](#56-search)).

### 6.8 OGC API – Maps

A collection with a map link offers a `map` query. Its fields are shown where the API declares
them: by a Maps conformance class, by the MetOcean Maps profile draft, or in the API definition. A tag in
the field's head says which.

| Field | Parameter | Description |
|---|---|---|
| Style | path `…/styles/{styleId}/map` | The collection's styles. A style can fill other fields from its own link. |
| Box | `bbox`, `bbox-crs` | **Match the map view** sets the box, size and CRS to the map's view, so the image fits the map. **Draw on the map** draws a box. |
| Size | `width`, `height` | **Use the map's size**; **Keep the box's shape**. |
| Coordinate system | `crs` | The collection's CRSs. |
| Parameter | `parameter-name` | The collection's `parameter_names`. |
| Time | `datetime` | As for EDR. |
| Level | `subset=vertical(…)` or `elevation` | The collection's levels. |
| Model run | `subset=reference_time(…)` | **Latest**, or a run. |
| Subset | `subset` | `axis(low:high)` or `axis(value)`. |
| Output format | `f` | Maps 1.0 negotiates the format with `Accept`; `f` is shown where the API definition lists it. |

Under **More**: **Background** (`transparent`, `bgcolor`), **Outside the CRS** (`void-transparent`,
`void-color`), **Centre** (`center`, `center-crs`), **Scale** (`scale-denominator`), **Subset CRS**
(`subset-crs`), **Quality** (`quality`) and **Format by Accept**. **Format by Accept** sets the
request's `Accept` header, which is not in the URL; a copied `curl` command includes it.

**Map layers** under the form puts the map on the map pane:

- **Add layer** draws what the form has chosen over the map's view. The application uses the
  collection's tiles when they can show every choice, and otherwise requests the map again for each
  view.
- **Add animated series** adds one frame for each time the collection lists in the chosen range, up
  to 48. A playback bar appears on the map. See [7.7](#77-maps-layers-and-animation).

### 6.9 The request URL and the form

The form and the request URL follow each other:

- Changing the form rebuilds the URL. Changing the form never sends the request.
- You can edit the URL. Your edit replaces the form's URL, and a reset button, **Discard URL edits**,
  appears in the field. Later changes in the form change only the parameters they set.
- When you press `Enter` or leave the field, the form and map take what they can from your URL: the
  query, the instance, the location, the item and the values. What the form cannot hold, such as a
  polygon with a hole, stays in the URL and is sent as typed.
- A URL for another collection opens that collection. A URL for another API loads that API when you
  press **Send**.
- `Esc` in the field puts back the text it had before you started typing.

### 6.10 Validation while you build

The application checks the request as you build it, against three sources:

- **EDR:** the parameters each query requires, and their grammar.
- **The collection's metadata:** its parameters, output formats, CRSs, times, levels and extent.
- **The API definition:** the operation in the OpenAPI document, its required parameters and their values.

Each finding is shown under its field:

| Rating | Colour | Meaning |
|---|---|---|
| missing | orange | A required value is not set yet. |
| error | red | The request breaks a rule that the standard says SHALL or MUST. |
| issue | orange | The request breaks a SHOULD, or looks wrong with no rule behind it. |
| note | grey | Worth knowing. |

The line under the query row sums them up, such as **Missing: coords** or **1 error: f**. Each name
is a link to its field. The line also says **✓ Nothing missing**, and **Checked against the API
docs** when the application has read the OpenAPI document.

Findings link to the section of the standard they rest on. Findings from the API definition have an **API
definition** chip that opens the document at the parameter.

### 6.11 Sending

Press **Send**, `Cmd+Enter` (from anywhere), or `Enter` in the request URL.

The application never blocks a request: a server's answer to a wrong request can be what you are
testing. When the request has errors or missing values, **Send** is orange with a count, and its
tooltip lists them. On a touch screen, a tap lists them first, with **Send anyway**.

Opening a shared link or following a URL never sends a request.

While the request waits for its response, the Response pane counts the seconds, and **Cancel** stops
it. See [8.1](#81-the-response-pane).

## 7. The map

### 7.1 What the map shows

- **The collection's extent:** a dashed outline labelled **Collection extent, where it says it has
  data**. The map zooms to it when a collection opens.
- **Locations** of an EDR collection: blue points, lines or areas. The picked one is orange.
- **The request's geometry:** points, a circle, a line, polygons or a box.
- **The response's data:** CoverageJSON cells in a geographic CRS, and Maps images placed by their
  `Content-Bbox`.
- **GeoJSON:** a GeoJSON response sent from the form, and an item or location picked in search.
- **Maps layers** and animated series.

The basemap is Esri's World Dark Gray Canvas.

### 7.2 Moving the map

Drag to pan; use the mouse wheel or pinch to zoom. After you click the map, the arrow keys pan and
`+` and `-` zoom.

**Zoom to the overview** (the button at the bottom right) zooms to the collection's extent, its
locations, or the whole world.

### 7.3 Drawing

![The map with an area drawn over Scandinavia and the map card listing the polygon, with Zoom to, Undo and Clear polygons](images/manual/map-area.webp)

*Figure 11. An area drawn on the map.*

The map card, at the bottom left of the map, says what to draw for the chosen query:

| Query | The card says | Clear button |
|---|---|---|
| `position` | **Click points on map** | **Clear points** |
| `radius` | **Click points on map**, with the radius | **Clear points** |
| `area` | **Draw areas on map** | **Clear polygons** |
| `cube` | **Draw a box on map** | **Clear box** |
| `trajectory` | **Draw trajectory on map** | **Clear trajectory** |
| `corridor` | **Draw the corridor on map** | **Clear corridor** |

Once there is a geometry, the card lists it: the points with their latitude and longitude, or the
polygons with their vertices. **Zoom to** fits the map to it, and **Undo** takes back the last point.

For a radius query, the card has the radius slider and the units, once a point is set.

Clicking a GeoJSON feature on the map opens its properties. Where a feature and a drawing click
meet, the feature is picked.

### 7.4 Locations on the map

When the chosen query takes no geometry, click a location to pick it: the query changes to
`locations` and the **Location** field shows it. A panel beside the map shows the location's
properties. Click an empty spot to unpick it.

### 7.5 The collection panel

The dark panel at the top left of the map shows the open collection: its status line, title, id
and extent chips. Drag it by its handle. Its arrow button, or `I`, opens the description, the
details and the queries.

### 7.6 Layer manager

Press the layers button in the top bar, or `L`, to open **Map Layers**. Each layer has:

- a handle to drag it up or down (the first row is on top);
- a chip with its type: **Extent**, **Locations**, **Markers**, **Area**, **Radius**, **Map**,
  **Map (tiles)** or **GeoJSON**;
- **Hide layer** or **Show layer**, and **Remove layer**;
- an **Opacity** slider.

The response's cells and images are not in the layer manager. Their controls are in the Response
pane and on the map's data card.

### 7.7 Maps layers and animation

![An animated series of the DMI radar composite on MeteoCore, with the playback bar at the bottom of the map](images/manual/maps-animation.webp)

*Figure 12. An animated series of a radar composite.*

An animated series plays from the playback bar at the bottom of the map:

- **Jump to start**, **Step back**, **Play** or **Pause**, **Step forward** and **Jump to end**;
- **Playback speed**, from 0.5 to 8 frames a second (2 by default);
- the **Frame** slider and the frame count;
- **Remove series**.

Under the bar: the collection's title and the frame's time.

## 8. Reading a response

### 8.1 The Response pane

The Response pane opens when a request is sent. Its header gives the status, the time from sending
to the last byte, the size of the body and its media type, such as
`200 OK · 2.23 s · 7.6 KB · application/vnd.cov+json`. The status is green for 2xx and red
otherwise.

When the request failed, **Error fetching data:** says why, with the server's own message where it
gives one:

| Status | Message |
|---|---|
| 401, 403 | **Authentication failed (401)**, then the server's message and **Check your credentials in Settings (S).** |
| 404 | **Not found (404)** and the server's message, or **Endpoint not found (404). Verify the query URL is correct.** |
| 429 | **Too many requests (429)** and the server's message. **Wait a moment and try again.** |
| 5xx | **Server error (500)** and the server's message, or **The API returned an internal error.** |
| Other 4xx | **The server rejected the request (400)** and the server's message. |
| No response | **CORS blocked**, or **Network error**. |

**Try again** sends the request again. It is offered for the statuses 408, 425, 429, 500, 502, 503 and
504, and for a failure with no response.

While the request waits for its response, the pane shows **Waiting…** and counts the seconds, such
as **Waiting… 12 s**. **Cancel** stops the request. The pane then says **Cancelled after 12 s, before a
response came.**, which is not an error, and **Try again** sends the request again. Sending another
request, opening a stored response or loading another API also stops a request that is waiting.

The response stays in the pane until the next request. When the request URL has changed since, the
header says what was sent. Loading another API, or **Reload**, clears the pane, as it clears the
request bar. A request URL of another API sent from the request bar loads that API first, and its
response stays.

### 8.2 Tabs

| Tab | Shown for |
|---|---|
| **Data** | CoverageJSON, EDR locations lists, Features items, IWXXM, images and binary downloads |
| **Raw** | Any response except an image or binary response |
| **Headers** | Any response |
| **Sizes** | Any response |
| **Checks** | Any response |

**Data** opens first when there is one; otherwise **Raw**. The tab you choose is kept for the next
response that has it.

The **Checks** tab shows how many causes of each kind its checks found, such as **2 errors · 3
issues**: in red where there is an error, otherwise in orange. Where there are only notes, it shows
their number in blue, such as **2 notes**.

### 8.3 Data: CoverageJSON

A line at the top describes the response, such as **Grid: 109 × 69 cells, every 0.25°, 1 time, 1
parameter**. When the data can be shown in more than one way, toggles choose the view.

#### An area or cube as cells

<img src="images/manual/response-grid.webp" alt="The Data tab with a grid of temperature cells, the parameter, the zoom buttons, and a pinned cell's readout" width="520">

*Figure 13. A grid of cells, with a pinned cell.*

The view is called **Grid**, **Points**, **Cells** or **Section**, after the response's shape.

- The **parameter picker** at the top left chooses the parameter.
- **On the map** draws the same cells on the map. On the map, a card has the parameter's colours,
  steppers and **Opacity**.
- A **step bar** for each axis with more than one value, such as `t` or `z`, steps through it.
  Stepping sends no request.
- **+**, **−** and **Fit** zoom the picture, as do the mouse wheel with `Cmd` or `Ctrl`, and a pinch.
- **The readout** shows the value of the cell you point at: its value as sent, its indices, its
  place and its JSON pointer. Click a cell to pin it. A pinned cell has **Unpin**, **Copy path**,
  **Open in Raw** and **Check with position**, which puts a position request for that cell in the
  request URL.
- **The legend** is a histogram of the values. Point at a bar to light its cells; click it to keep
  them lit.
- **Colour range:** **Auto** gives values far from the rest their own colours, so they don't stretch
  the scale. **All values** or **Set** gives a range of your own.
- **Colour scale:** **Sequential**, or **Around 0** for values on both sides of zero.
- **Try it:** **Flipped N–S** or **Flipped E–W** draws the picture flipped, to test whether a server
  writes its rows in the wrong order. A flipped picture is marked as such.
- Notes under the legend point out what is worth a look, such as likely fill values, nulls or
  missing units.

A response with more than 5,000,000 values is not drawn until you press **Draw it anyway**.

With the picture focused: the arrow keys move the pinned cell, `+` and `-` zoom, `0` fits and
`Esc` unpins.

#### Levels at a point: profiles

<img src="images/manual/response-profile.webp" alt="The Profile view: temperature and humidity against pressure level, one panel each" width="520">

*Figure 14. Profiles of temperature and humidity.*

A response with several levels at one or a few points is shown as a **Profile**: a panel for each
parameter, with the levels on the vertical axis.

- **Log**, **Linear** or **Even** sets the spacing of the levels. **Flip** turns the axis over.
- **Same unit** draws parameters of the same unit in one panel.
- **All times** shows the other times' values as dots.
- A step bar for `t` steps through the times.
- Point at a level to read it; click to keep it. **Find in Raw** opens its value in Raw.

#### A time series: charts

<img src="images/manual/response-series.webp" alt="The Chart view: temperature, humidity and wind speed at 850 hPa over Helsinki, a chart each" width="520">

*Figure 15. A time series, a chart for each parameter.*

A response with more than one time at a point is shown as a **Chart**: a row per parameter with its
range, mean and count of values. Point at a chart to read every row at that time. A dashed line
marks where the time step changes.

#### A path

A Trajectory or a Section is shown as positions along the path, with the distance in kilometres for
longitude and latitude. With levels, it is drawn as a **Section**, with the request's points marked
A, B, C under it and a small map of the path beside the readout.

#### Figures and Table

**Figures** lists each parameter with its count of values and nulls, and its range and mean.
**Table** lists the values, a row for each time, place and level.

#### A response the application cannot read

When a CoverageJSON response cannot be drawn, a box says why, such as **The domain is at a link, not
in this response**. **Raw** has what was sent.

### 8.4 Data: other formats

<img src="images/manual/response-features.webp" alt="A table of 50 hydrometric stations from MSC GeoMet" width="520">

*Figure 16. Features items as a table.*

- **Features items, Records and EDR locations:** a table with **ID**, a name column, **Geometry** and
  every property. The line above gives the count, and `numberMatched` and `numberReturned` where the
  response has them. Search the table in its search field: **Search items...**, **Search records...** or
  **Search locations...**. Click a row to show the feature on
  the map. The table shows 100 rows a page; it does not follow the response's `next` link.
- **A single item:** its id, geometry and properties, with **See it on the map**.
- **IWXXM:** rendered for reading.
- **Images**, such as a Maps response: **Fit** or **1:1**, **On the map** and its opacity. A table
  under the image compares what the headers say (`Content-Type`, `Content-Crs`, `Content-Bbox`,
  `Content-Datetime`) with what was asked.
- **Binary responses**, such as NetCDF, GRIB2 and GeoTIFF (`image/tiff`). **Data** shows the format
  when known, the content type, the size and the headers the browser can read. **Download** saves
  the response as a file. Its name comes from `Content-Disposition` when available, or the request URL.

A landing page, a collections document, a STAC catalogue or GeoJSON from an EDR data query has no
**Data** tab. A GeoJSON response from a data query is drawn on the map as **(Fetched)**.

### 8.5 Raw

<img src="images/manual/raw.webp" alt="The Raw tab of KNMI's collections response: 40 lines flagged, the current finding, and the JSON with the flagged line highlighted" width="520">

*Figure 17. Raw, stepping through flagged lines.*

**Raw** shows the response's text with line numbers and syntax colours. JSON is shown indented by
two spaces, so its line numbers can differ from the bytes as sent.

- When findings point into the response, **N lines flagged** is shown, with previous and next
  buttons (`Cmd+↑`, `Cmd+↓`). The bar under it shows the current line's finding.
- A **line N** link in **Checks**, **Open in Raw** and **Find in Raw** go to a line in Raw. A cause's
  **Open in Raw** in the validation popover opens its document with every place of the cause flagged
  (see [9.5](#95-validating-the-service)). In the **Checks** tab, a cause's **Open in Raw** flags only
  its places in this response; the bar names the cause, and **All findings** flags every finding
  again (see [9.2](#92-the-checks-tab)).
- The copy button at the right of the tabs copies the response exactly as received.

Raw has no search of its own and no folding.

### 8.6 Headers

**Headers** lists the request's `Accept` header and the response's headers. A browser lets a page
read only the headers the API exposes with `Access-Control-Expose-Headers`, so the server may have
sent more.

### 8.7 Sizes

**Sizes** gives the size of the request's URL, the body unpacked and on the wire, the compression and
whether the response came from the browser's cache. Where the browser hides a value, a hint says
which header the API could send to show it, such as `Timing-Allow-Origin`.

### 8.8 Copying

Copy a text response from **Raw**. To save a binary response, choose **Download** in **Data**.
A pinned cell's **Copy path** copies its JSON pointer.

## 9. Checks and validation

### 9.1 Ratings

Every finding has one of these ratings:

| Rating | Meaning | Counted against the service |
|---|---|---|
| **error** | Breaks a rule that the standard says SHALL or MUST. | Yes |
| **issue** | Breaks a SHOULD, or is something the server should fix that no rule names. | Yes |
| **note** | An observation, or something a rule allows. | No |
| **pass** | Checked and found right. | No |
| **the app's** | A fault in the application itself, such as a schema that did not load. It says nothing about the service. | No |

A collection or a response with notes only is valid.

### 9.2 The Checks tab

<img src="images/manual/checks.webp" alt="The Checks tab for a MeteoCore profile: under The format, the schema and Content-Type pass; under The data, two notes and several passes; under Against the collection, passes" width="380">

*Figure 18. Checks for a profile from MeteoCore.*

The Checks tab lists the findings for the response, grouped as:

- **The format:** the schema check, with what it found, such as **CoverageJSON 1.0 schema: No faults
  found** or **… schema: 2 errors · 3 issues · 5 notes**, then the media type and the format asked
  for. What the schema found is listed under it by cause (see below).
- **The data:** what is in the response, checked against the standard and against the request.
- **Against the collection:** the response checked against the collection's metadata. The heading
  names the collection, such as **Against the collection: ecmwf-ifs-pressure**.
- For a Maps request: **The map, against OGC API – Maps 1.0** (for an error response, **The answer,
  against OGC API – Maps 1.0 and the API**), **About the request, not the server** and **What the
  browser could read**.
- For a collection's own document, `/collections/{collectionId}` of the loaded API, once it is sent:
  **The collection's fields**, each named as the JSON spells it and checked as the collection's entry
  in `/collections` is ([6.1](#61-the-open-collection)), and **Against its entry in the list of
  collections**, each field that differs from the collection's entry in
  `/collections`, with what each has. A difference is an error where the standard the collection
  is served under asks the two to be the same: id, title, description and extent in EDR
  (`/req/collections/src-md-success C`), and those, itemType and the list's links in Features 1
  (`/req/core/sfc-md-success B`), which a Records API keeps too. Any other difference is a note.

The landing page, `/conformance`, `/collections` and a collection's own document of the loaded API,
sent from the request line, are checked with the schemas of the standards the API declares, under
**The format**. A collection's own document is checked with the part of each collections schema for
one collection, of the standard it is served under.

What the schema found is listed by **cause**, as in the checks of the API
([9.5](#95-validating-the-service)): one row for each fault, however many places it has, errors first,
then issues, with the notes folded under **Notes** and their number. A row says what is wrong, such
as **No default_output_format in variables**, where its places are, such as **44 places in 22
collections** or **329 places: 7 query types in 47 collections**, the place in general, such as
`/collections/*/data_queries/*/link/variables`, and the rules it rests on. Press a row to open it:
**Found** and **Expected**, its collections, its first places and **Show all N places**. **Open in
Raw**, or a place, opens **Raw** with only the cause's places flagged, at that place or the first;
the previous and next buttons, or `Cmd+↑` and `Cmd+↓`, step through them, and **All findings**
flags every finding of the response again.

The loaded API's `/collections`, sent from the request line, lists the same causes as **Collections**
in the checks of the API: its entries' fields are checked as the load checks them, and a field is
counted once where a schema found the same member missing or wrong. A collection's own document
counts a field once in the same way.

The other findings, about the data and against the request, the collection and a map, are listed one
by one, errors first, then issues, notes and passes. A finding about a place in the response has a
**line N** link to it in Raw.

When no check applies, the tab says **No schema applies to this response, so there was nothing to
check it against.** A check that could not run says so under **The format**, such as **The response
couldn't be checked: …**, as the application's own fault, not counted against the server.

### 9.3 Citations

A finding ends with links to the statements of the standards it rests on, for example:

- `EDR 1.2 /req/edr/rc-collection-info G, test B.10`: the requirement, its statement, and the test
  in the Abstract Test Suite;
- `CoverageJSON 9.3`: a section of the CoverageJSON standard;
- `Maps 1 /req/core/map-response C`.

EDR findings cite the version the API declares: 1.2 if it declares 1.2, otherwise 1.1. A line above
the findings says which, such as **The API declares EDR 1.0; cited against EDR 1.1**.

Where two standards differ, such as CoverageJSON and EDR on the CoverageJSON media type, the finding
cites both and says that they differ.

### 9.4 What is checked in a response

**CoverageJSON:**

- the CoverageJSON 1.0 schema, each coverage checked as the domain type it inherits;
- the media type, `application/vnd.cov+json`;
- that every parameter's values fit its shape and axes, and that the axes are in order;
- the temporal reference system and the form of every time;
- the spatial and vertical referencing: the CRS of x and y, z's direction and unit;
- the parameters: labels, language tags and units;
- the values: nulls, likely fill values and uneven steps, as notes.

**Against the request and the collection** (EDR data queries):

- the format asked with `f`, or the collection's `default_output_format`;
- the parameters asked with `parameter-name`, and only those; or, without it, every parameter the
  collection lists;
- the times against the `datetime` asked and the collection's extent;
- the levels against the `z` asked and the collection's levels.

**EDR locations lists:** the EDR locations schema, the media type `application/geo+json`, and that
every location has an id.

**Maps responses:** the status, `Content-Type` against `Accept` and `f`, the image's size,
`Content-Crs`, `Content-Bbox` and `Content-Datetime`, and which headers the browser could read.

Features items, Records, STAC and IWXXM responses are not checked in the Response pane.

### 9.5 Validating the service

<img src="images/manual/validation.webp" alt="The checks of KNMI EDR: 7 causes from 83 findings, a note open with its collections, its first places, Show all 20 places and Open in Raw, and under the list what the API was checked against" width="380">

*Figure 19. The checks of KNMI's EDR API, with one note open.*

When an API loads, the application validates its landing page, conformance and collections with the
JSON schemas of the standards it declares:

| Declared conformance class | Schemas |
|---|---|
| `ogcapi-common-1/1.0/conf/core` | Common Part 1 |
| `ogcapi-common-2/1.0/conf/collections` | Common Part 2 |
| `ogcapi-features-1/1.0/conf/core` | Features Part 1 |
| `ogcapi-features-2/1.0/conf/crs` | Features Part 2 |
| `ogcapi-edr-1/1.0`, `1.1` or `1.2` `/conf/core` | EDR Part 1 of that version |
| `ogcapi-records-1/1.0/conf/core` | Records Part 1 |
| `ogcapi-maps-1/1.0/conf/core` | Maps Part 1 |

When no class matches, the EDR 1.1 schemas are used, and the checks say that EDR 1.1 was assumed.
When no schema can be loaded, the landing page, conformance and collections are **not checked**, and
the checks say **Not checked: the app couldn't load its schemas. Reload to try again.** under **The
app's**.

A collection in the collections response is checked only with the schemas of the standard it is
served under, as its fields are checked. On an API that declares EDR and Maps, a Maps collection
is not checked with the EDR schema, nor an EDR collection with the Maps schema. A Records catalog is
also checked with the Features schemas, and every collection with Common Part 2's. A collection
served under none of the standards the API declares is checked with every schema, as before, and so
is the rest of the response, such as its links. An assumed EDR 1.1 checks every collection.
A conformance class that the application cannot read, under a standard it checks, is an issue:
**Unknown conformance class**. Examples are a class with a patch version, such as `1.0.1`, or with
`/req/` in place of `/conf/`. A well-formed class of a version the application does not know yet is
marked **the app's**, since the application may be the one behind. Either finding says what was
left unchecked.

The application also validates:

- each collection's entry in the collections response, with its causes on the collection's status
  line;
- the fields of every entry in the collections response, against what the standard the collection
  is served under (EDR, Features, Records or Maps) asks of them, in the list the load already has,
  with no further requests. A fault is one cause across the collections that have it, such as **No
  description** in 20 collections. Where a schema already found the same member missing or wrong in
  an entry, only the schema's cause counts. A collection's own document, `/collections/{collectionId}`,
  is not checked until it is sent;
- an EDR collection's locations list;
- the OpenAPI document, against the OpenAPI 3.0 or 3.1 schema, and for consistency with EDR and the
  collections. When the landing page links more than one (`service-desc`), the first that loads is
  checked, and a link that does not load is a finding about the landing page.

The shield in the top bar shows the result. Its findings are counted by **cause**: one check failing
in one way, at one kind of place. The same fault in 131 places in 22 collections is one cause.

- A badge counts the causes that are errors and issues. Notes and the app's own faults are not
  counted.
- The popover's title names the API as the top bar does, such as **Checks of KNMI EDR**, with the
  number of errors, issues and notes. The line under it says **N causes from M findings**, or **No
  faults found in what was checked: …** when there are none.
- A row for **Landing page**, **Conformance**, **API definition** and **Collections**, then
  **Locations** when a locations list was validated, counts each document's causes as the strip in
  the API pane does. A document whose own request failed, or that could not be checked, says **not
  checked** in grey, with the count of its failure beside it, such as **1 issue · not checked**. The
  line under the title then names it, and the shield does not show its tick.
- One row per cause follows, errors first, then issues: a title saying what is wrong, such as **No
  default_output_format in variables**, where its places are, such as **131 places in 22 collections**, **329
  places: 7 query types in 47 collections** or a JSON pointer, the place in general, and the rules
  it rests on. A member missing below the document or the entry is named with the last member of
  its place, as **in variables** for `/data_queries/*/link/variables`; one missing in the entry
  itself is just **No description**. **found by 3 schemas** says that more than one schema found the same fault, and **2
  folded in** that findings saying only that another form the schema allows failed too were counted
  with it. The notes are folded under **Notes** and their number. The app's own faults are listed apart under
  **The app's**. After 50 rows, **Show N more causes** lists the rest.
- At the bottom, **Checked against …** says what the API was checked against: the schemas of the
  standards it declares, its API definition's OpenAPI version, and the API definition against the
  collections. For FMI: **Checked against EDR 1.2 and EDR 1.0 (1.0.1 corrigendum), Common 1 and
  Common 2 (not yet published); OpenAPI 3.1; the API definition against the collections.** Where
  the EDR 1.1 schemas were assumed, it says **Checked against EDR 1.1, assumed: the API declares no
  class the app knows**.

When a load fails, its cause is also said where the collections list would be, in the same words as
its row here.

A cause cites only the standards the API declares. An OpenAPI document checked for EDR, Common Part 1
and Features Part 1 cites those of them the API declares. Where the API declares none of them, the
rules are cited with **(not declared: assumed)**.

Press a row to open it. An open cause shows:

- **Found**: the values at its places, such as **180, 360, 720, 1440, 60 and 10 more (numbers)**, and
  **Expected**: what the schema expected, such as **a string or null**;
- **Found by**: the schemas that found it, where more than one did, and **Folded in**: the findings
  counted with it;
- **Collections**: the first 8 collections it is in, with the number of places in each, and **+N
  more**;
- **Places**: the first 5 places, each with its JSON pointer and the value found there.

**Show all N places** lists the places 100 at a time, with previous and next buttons. Press a
collection to list only its places, and **All collections** to list them all again. Up to 1,000 places
of a cause are listed.

**Open in Raw**, or a place, opens the cause's document in the Response pane's **Raw** tab with every
place of the cause flagged, at that place or the first. The previous and next buttons, or `Cmd+↑` and
`Cmd+↓`, step through them (see [8.5](#85-raw)).

The counts of errors, issues and notes at the top, and the rows of the documents with causes, filter
the list: press one to list only its causes, such as **2 of 10 causes: errors**, and press it again,
or **Show all**, to list them all. With notes chosen, the notes are listed open.

On a phone, the checks fill the screen, with **Close** at the top, and an open cause shows its first
3 collections and 3 places.

### 9.6 For API developers

To test a service:

1. Load it, and open the validation shield. Fix the errors and issues in the landing page,
   conformance and collections first: a client depends on them.
2. Open each collection, press its status chip, and read **Checks of its entry in /collections**:
   its causes and each field of its entry. Send `/collections/{collectionId}` from the request line
   to check the collection's own document.
3. Build each query that the collection offers. The form's findings show where the metadata, the
   API definition and EDR disagree.
4. Send each query, and open **Checks**. Use a cause's **Open in Raw**, or the **line N** links, to
   find the place in the response.
5. Look at the data in **Data**. A picture of cells that looks flipped, a profile in the wrong order
   or a chart with gaps is often a server fault that no schema finds.

Common findings and what to do:

| Finding | What to do |
|---|---|
| CORS error | Send `Access-Control-Allow-Origin`, and `Access-Control-Expose-Headers` for the headers a client needs to read. |
| Content-Type is not `application/vnd.cov+json` | Send CoverageJSON with the media type the standard gives. |
| A parameter has no unit | Give every parameter a unit, with a UCUM symbol where one exists. |
| Unknown conformance class | Declare the class exactly as the standard writes it: `…/spec/{standard}/{major.minor}/conf/{class}`. |
| Times outside the collection's extent | Make the extent cover the data, or the data fit the extent. |
| No datetime was asked for. The server sent N times | A note: check that the default is what you intend. |

## 10. Sharing and copying

**Share** copies a link that reopens the request. The link is the application's address with
`#request=` and the request URL. Opening it:

1. Loads the request's API (a known service or custom service if the URL matches one);
2. Opens the collection;
3. Fills in the form and the map from the URL, and zooms to its geometry;
4. Does **not** send the request: press **Send**.

If the link cannot be followed fully, a notice says so, and the request is still in the request bar.

**Copy as** copies:

- **URL:** the request URL, with spaces encoded.
- **curl command:** `curl -i '<url>'`, with an `Accept` header if the request has one, and
  placeholders for stored credentials.

Stored credentials are never in a link or a copy. A key that you typed into the URL yourself stays.

## 11. Keyboard shortcuts

Single-letter shortcuts do not work while a text field has focus. Press `?` to show the shortcuts in
the application.

| Key | Action |
|---|---|
| `A` | The API pane, or back to the open collection |
| `B` | Show or hide the Request pane |
| `M` | Show or hide the Map pane |
| `R` | Show or hide the Response pane |
| `S` | Open or close settings |
| `L` | Open or close the layer manager |
| `V` | Open or close the validation results |
| `I` | Open or close the collection panel on the map |
| `/` | Search |
| `?` | Show the keyboard shortcuts |
| `PageDown`, `PageUp` | Next or previous collection; in the API pane, scroll the list |
| `Cmd+Enter` | Send the request |
| `Enter` in the request URL | Send the request |
| `Esc` in the request URL | Undo your typing |
| Arrow keys, `+`, `-` | Pan and zoom the map, after clicking it |

In the Response pane:

| Where | Key | Action |
|---|---|---|
| Raw | `Cmd+↑`, `Cmd+↓` | Previous or next flagged line |
| A picture of cells (click it first) | Arrow keys | Move the pinned cell |
| | `+`, `-`, `0` | Zoom in, zoom out, fit |
| | `Esc` | Unpin |
| A profile | `↑`, `↓`; `←`, `→` | The level; the time |
| A step bar | `←`, `→`; `Home`, `End` | A step; the first or last |
| A pane divider | `←`, `→` | Resize the pane |

In search: `↑`, `↓` to move, `Enter` to choose, `Tab` to change tabs, `Esc` to close.

## 12. Troubleshooting

| Problem | Cause | What to do |
|---|---|---|
| **CORS error**, or **CORS blocked** | The API does not allow requests from other sites. | Ask the API's provider to send `Access-Control-Allow-Origin`. See [4.4](#44-local-and-private-apis). |
| **Connection failed**, or **Network error** | The API is down, unreachable, or blocking CORS. A browser cannot tell these apart. | Open the URL in a browser tab. Check the VPN or network. |
| An `http://` API does not load from the online application | The browser blocks plain HTTP from an HTTPS page. | Use `localhost`, or run the application with npx or Docker. |
| Chrome asks to access devices on your local network | Chrome's local network permission. | Allow it. |
| **Authentication error**, or **Authentication failed** | Missing or wrong credentials. | Add or check the custom service's credentials ([4.3](#43-custom-services-and-authentication)). |
| **Too many requests (429)** | The server limits the rate of requests. | Wait, then **Try again**. |
| Clicks on the map add no point | The click is outside the collection's spatial extent, or the collection has none. | Click inside the dashed extent. |
| **Send** is orange | The form has missing values or errors. | Read the tooltip, or the line under the query row. You can still send. |
| **The form can't read this. It's sent as typed** | The URL has a value the form cannot hold. | Nothing, if it is intended. |
| **Not checked: the app couldn't load its schemas** | No schema could be loaded. | Press **Reload**. If it persists, report an issue. |
| **Unknown conformance class** | A declared class has a typo, a patch version or `/req/` in place of `/conf/`. | Fix the class URI in the server's conformance document. |
| A finding marked **the app's** | A fault in the application. | Report an issue from the settings drawer. |
| The picture of cells looks upside down | The server may write its rows in another order than its axes say. | Compare with **Try it**, **Flipped N–S**, and **Check with position**. |

## Appendix A: Standards and versions

| Standard | Document | Versions | Used for |
|---|---|---|---|
| OGC API – Common Part 1: Core | 19-072 | 1.0 | Schemas, citations |
| OGC API – Common Part 2: Geospatial Data | 20-024 (not yet published) | 1.0 | Schemas; cited in notes only |
| OGC API – Features Part 1: Core | 17-069r4 | 1.0 | Schemas, items, citations |
| OGC API – Features Part 2: CRS by reference | 18-058r1 | 1.0 | Schemas, citations |
| OGC API – Features Part 3: Filtering | 19-079r2 | 1.0 | Queryables, citations |
| OGC API – EDR Part 1: Core | 19-086r5 (1.0.1), 19-086r6 (1.1), 19-086r9 (1.2) | 1.0, 1.1, 1.2 | Schemas, queries, checks; citations of 1.1 and 1.2 |
| OGC API – Records Part 1: Core | 20-004r1 | 1.0 | Schemas, items, citations |
| OGC API – Maps Part 1: Core | 20-058 | 1.0 | Schemas, map requests, checks, citations |
| OGC CoverageJSON | 21-069r2 | 1.0 | Schema, checks, citations |
| OpenAPI | | 3.0, 3.1 | Validation of the API definition |
| GeoJSON | RFC 7946 | | Locations and items |
| BCP 47 language tags | RFC 5646 | | Parameter labels |
| MetOcean Common Profile for OGC API | Draft | | Cited in notes only |

EDR 1.0's own text is not cited: an API that declares EDR 1.0 is cited against EDR 1.1, which
words the same requirements.

The application bundles the JSON schemas it uses. The EDR 1.0 schemas are those of the 1.0.1
corrigendum, which `schemas.opengis.net` serves under `edr/1.0`, with the bounding box as EDR 1.0.0
defines it. The 1.0.1 schemas' `extent.temporal.values` format is `date-time`, while their own
description allows repeating intervals; such values are notes. EDR 1.2 removed the format.

## Appendix B: Glossary

| Term | Meaning |
|---|---|
| API root | The URL of an API's landing page. |
| Collection | A set of data that an API offers, described by its metadata: extent, parameters, queries and formats. |
| Conformance class | A URI that says which part of a standard an API implements, listed in its `/conformance` document. |
| CoverageJSON | A JSON format for coverages: values on a domain of axes, such as a grid, a point series or a profile. |
| CRS | Coordinate reference system. |
| Custom service | A service you add in the settings, with or without credentials. |
| Data query | An EDR request type, such as `position` or `area`, listed in a collection's `data_queries`. |
| Domain type | The shape of a coverage's domain, such as Grid, PointSeries, VerticalProfile or Trajectory. |
| Extent | Where and when a collection has data: spatial, temporal, vertical and other dimensions. |
| Finding | One result of a check: an error, an issue, a note or a pass. |
| Instance | One version of a collection, such as a model run, with its own queries. |
| JSON pointer | A path to a value in a JSON document, such as `/ranges/t/values/12`. |
| Landing page | An API's root document, with links to its other resources. |
| Location | A named place that an EDR collection offers data for. |
| OpenAPI document | The API's description of its operations, also called its API definition. |
| Parameter | A quantity a collection has data for, such as temperature, listed in `parameter_names`. |
| UCUM | The Unified Code for Units of Measure. |
| WKT | Well-Known Text, a text form of geometries, such as `POINT(24.94 60.17)`. |
