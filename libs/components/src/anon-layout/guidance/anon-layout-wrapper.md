## Wrapper

`AnonLayoutWrapperComponent` reads route data and passes it to the anon layout. See the
[Anon Layout docs](?path=/docs/component-library-anon-layout--docs) for how to set it up in your
routes.

### Changing the layout from a page

To change the title, subtitle, icon or other layout data after the route loads, inject
`AnonLayoutWrapperDataService` in a child component and call `setAnonLayoutWrapperData()` with the
fields to change. Call `resetToCachedRouteData()` to go back to what the route declared.
