# estate-salesman-map

Simple Leaflet app for searching POIs around a chosen location.

Search areas can be set by distance or estimated walking time. Walking time is
converted at 4 km/h (about 67 m/min) and shown as a straight-line radius; it
does not account for walking routes.

POI categories include healthcare, fitness and sports, coworking spaces, office
buildings, shops, public transport, education and recreation. Office buildings
use the `building=office` tag and are not necessarily coworking spaces.
Availability depends on how places
are tagged in OpenStreetMap; the selection is not an exhaustive list of OSM
features. Changing the location, area or POI types clears previous results;
select Find POIs again to search with the new settings.

## Run locally

Do not open `index.html` directly via `file://`.
Run a local HTTP server instead:

```bash
# Python 3
python -m http.server 5500
```

Then open:

http://localhost:5500

## Note about map tiles

The app uses OpenStreetMap's public tile server; no API key is required.
It requires an internet connection and a valid HTTP Referer, so serve the app
over HTTP(S) and do not configure a referrer policy that suppresses it.
The public tile service is best-effort and subject to the
[OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

## POI data

POI searches use Overpass API. If the primary server fails or times out, the
app retries using the public OpenStreetMap France Overpass server. The selected
coordinates and search area are sent to the server processing the query.
Both services are best-effort; try again later if neither is available.

Café Grandaire and Nafora Café at Voltairestraße 11, Berlin, are local
exceptions shown under Cafés. Their shared position is the approximate OSM
building location, not the locations of their entrances. They are omitted if
a nearby OSM café with the same name is found; review these exceptions when
OSM data changes. Sources: [Café Grandaire](https://grandairecoffee.de/en),
[Nafora Café](https://naforacafe.com/), and the
[OSM building](https://www.openstreetmap.org/way/625662919).