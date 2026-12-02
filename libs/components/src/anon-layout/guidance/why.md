## Why

### Router only, not in templates

Composing the layout through routes gives each page nested routes and named outlets, and keeps the
layout in one place per client. The wrapper stays mounted while the user moves between its child
routes, and updates the title, subtitle and icon from each route's data. Raise it if a page can't be expressed as a child route.
