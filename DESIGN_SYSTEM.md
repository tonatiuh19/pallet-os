# Pallet OS design system

Pallet OS is the software. A tenant is a business that runs on it. The first tenant is Jaztea. The product itself is jasmine paper, deep tea green, and amber. It sells whole pallets only. Cases are the inventory unit. Partial pallets stay on the floor.

## Color and type

- Tea `tea-900` `#0F3D24` is the rail, the login panel, and the email header.
- Jasmine `#FBF8EF` is the page and the email card.
- Amber `#F5B731` is the primary action on dark green, and the sign-in code.
- Display type is Fraunces. UI type is Inter.
- The favicon is a tea rounded square with the amber initials PO.
- Do not introduce a second palette for new screens.
- Do not put a tenant's name, warehouse, or supplier into product chrome, marketing, or fallback copy. Read those from the tenant row.

## Login

`/login` is two full-height columns (`h-[100dvh]`).

- Left, max 480px: email, then six code squares. A full paste, or the sixth digit, signs in on its own. Tapping outside the squares keeps the code step. Resend stays off for 5 minutes, with the wait and a spam note in a small badge. The server also refuses a new code within 60 seconds and the form shows that note. Scrolls on its own.
- Right, from `lg` up: a looping team film (`/brand/login-team.mp4`), a tea gradient, and the line "Run the team." The line sits low, over the dark foreground.
- Below `lg` the film is hidden. The form is the only column. No horizontal scroll.
- `prefers-reduced-motion` hides the film and keeps the tea panel and the line.
- Opening this page checks the httpOnly session first. A session still on the server returns you to the desk. It lasts 30 days, and a visit inside the last 15 days renews it. A network failure does not sign you out.

## Mobile shell

Same structure as Groundwork. Under 900px the left rail is hidden. A tea top bar stays sticky. A five-slot tab bar sits on the bottom: Dashboard, Inventory, Orders, Inbox, and More. More opens a full-width bottom sheet: a grip, a close control, section labels, and a two-column menu (one column under 360px). The signed-in name and sign-out sit at the bottom of the sheet. `main` is `min-w-0` and keeps clearance for the tab bar. Wide grids scroll inside their own region.

The rail and the sheet are split into Floor, Sales, Money, People, and Setup. The More sheet takes focus when it opens, keeps Tab inside it, and hands focus back to the More button when it closes. The signed-in name opens Profile. On the desktop rail that account block is two rows: the name and email, then the language control and sign-out. Dark mode is off.

## Loading

Every page and panel has its own skeleton in `skeletons.tsx`, with the size and position of the content it stands in for. `PageSkeleton` picks one by path while the session is checked. A bone is a soft tea tint with one light band moved by `transform`, and bones start 70ms apart. Real content rises in over them. Photos show initials until they decode. A live refresh never brings a skeleton back.

Every screen that waits on the network uses a tea shimmer, not a spinner or the word "Loading" alone. The signed-in shell draws the rail, the top bar, the tab bar, and the first page while the session resolves. Collection screens keep their title and search, then fill with card shapes under 900px and row shapes from 900px up. Dashboard, inventory, settings, shop, and inbox use the same bone for stats, cards, fields, and messages. `prefers-reduced-motion` holds the shimmer still.

## Motion

Motion explains what changed. It is short, uses one ease (`cubic-bezier(0.22, 1, 0.36, 1)`) or a spring, and moves only `transform` and `opacity`.

- Page: blocks rise 14px in order, 45ms apart (`pallet-page`). Forms in a panel do the same (`pallet-cascade`).
- Navigation: one highlight glides between items on the rail, the tab bar, and the conversation filters.
- Surfaces: a dialog scales in, a side panel slides from the right, a sheet slides up. Each has an exit. On a phone, a sheet and the More menu close with a downward swipe on the header.
- Numbers roll from the old value to the new one (`AnimatedNumber`). Status is a pill that pops when it changes (`StatusPill`). An order shows its four steps (`OrderTrack`).
- A record that arrives while a list is open rises in with an amber wash (`pallet-fresh`).
- Controls shrink slightly when pressed (`pallet-press`). Cards lift on hover only where hover exists.
- `prefers-reduced-motion` removes delays, loops, and movement everywhere.

## Demo desk

"Try the live demo" on the landing page and sign-in opens a private company with sample data, with no email and no code. Each visitor gets their own, for 24 hours, and leaving ends it. A bar at the top of every page shows the latest event. It opens the activity list, the demo's own shop, pause, and leave. About every 16 seconds, while the tab is visible, the next event arrives: an order, a message, a payment, a pickup, a lead, a delivery, or a shipment. A reply in Conversations gets an answer a few seconds later. Nothing leaves a demo: email, texts, calls, uploads, and invites are off at the API. People, companies, phones, and addresses are fictional.

## Lists

Collection screens use one grid: search, status, sort, and page all run on the server. Page size is 25. Under 900px each row is a card. From 900px up the table stays in a sideways-scroll region. The purchase totals above the grid stay the full ledger.

Add opens from a header button in a centered dialog. A row opens the same fields in a right-hand panel, including status actions. Under 900px both are a bottom sheet that stops above the tab bar. Order lines stay as recorded. Invoices and inbound receipts open read-only. Company settings and profile stay on their pages. A new SKU is a dialog.

Search, page, sort, direction, and status live in the URL query (`?q=&page=&sort=&dir=&status=`; a second grid on the same page uses a prefix such as `po`), so a reload or shared link keeps the view. Closing an Add form discards the draft. Required-field and format errors show under the form in small destructive text (`FieldError`), and a failed save repeats its message inside the open form (`ErrorNote`) so it is never hidden behind the overlay. Removing a contact asks first in an alert dialog with a destructive confirm. Convert and Remove buttons are disabled while a request is in flight. A lead's Converted status is the same as Convert to account.

## Conversations

The sales desk is a list and a thread. Filters are Open, Unread, Mine, Unassigned, and Closed. A reply can be a message or an internal note. Templates insert a text reply. Contacts are people who are not customers or leads yet, and convert into a lead. Instagram, Facebook, WhatsApp, and the website stay saved on the desk. Texts and calls leave only when Twilio keys are set. Until then they are saved and marked not sent. The phone button holds the dial pad, forwarding, voicemail, and blocked numbers. There are no group threads.

## Profile

`/profile` edits first name, last name, phone, and language. Email is the sign-in and stays read-only. The saved language is applied on the next sign-in. The header language control saves that same field when someone is signed in. The photo is cropped to a square, then stored on Vercel Blob. Remove photo clears it. A failed upload shows its error inside the crop dialog, with the message the server returned. `prefers-reduced-motion` does not change the crop.

## Email

Resend sends bilingual (English, then Spanish) mail from Pallet OS. The body names the tenant that owns the order. The shell is a tea header, a jasmine card, and an amber code block. No em dashes. `VITEST=true` and `NOTIFY_SANDBOX=true` dry-run every send.

## Roles

Controls follow the same role lists the API enforces (`client/hooks/use-can.ts`). Every role can open every page, but a button for an action the role cannot take is not drawn. Warehouse and sales see settings read-only, with no Save and no Add teammate. Only owners see the owner choice in the team role list. Warehouse sees customers, leads, contacts, templates and conversations read-only: no add, save, delete, convert, message composer, thread actions or phone desk. Sales and warehouse can record, pay and cancel orders, but only owner, admin and warehouse see Picked up and Delivered. Only owner and admin see New SKU and the phone line settings; owner, admin and warehouse see Receive and Physical count; owner, admin and sales can block and unblock numbers. Settings fields show their validation message under the field, and a save shows "Settings saved." The 404 page is translated and links back to the dashboard.

## Modules

Dashboard, inventory, orders, customers, leads, invoices, shipments and purchases, subcontractors, inbox, settings, and the public shop at `/shop/:slug`. `/shop` opens the first tenant.

The shop lists only products the tenant has listed (a stock-out shows as out of stock), never internal stock counts. The checkout form shows each field's validation message under the field (ZIP is 5 digits or ZIP+4, phone needs 10 digits) and a running order total (pallets × pallet price) above Place order. It offers only the payment methods the catalog returns; Card and ACH stay hidden until a processor is connected. Each placed order starts a fresh order attempt.

Inventory, receive, count, and order forms show their translated validation message under the form. Case price fields take dollars (18 means $18.00) and the app stores cents. Payment status in the orders grid and detail is translated. A failed pay or cancel closes the order surface and shows the error.

A paid order is the fan-out: next invoice number, case deduction, customer email, warehouse pick ticket, and subcontractor assignment when the address is covered.

Card and ACH stay unavailable until a processor is connected. Zelle and check can be recorded by the desk. Prices, Zelle tags, and warehouse addresses come from the tenant, not from the product.

## First tenant

Slug `jaztea`. Alex Gomez (`alex@disruptinglabs.com`) is the super admin and owner. Imported invoices run 1001 through 1061. The next number is 1062. On-hand stock matches the October 20, 2026 report: 370 cases of 16.9 oz and 178 cases of 64 oz.
