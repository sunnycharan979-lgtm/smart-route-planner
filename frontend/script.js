// ==========================================
// SMART ROUTE PLANNER
// COMPLETE FRONTEND JAVASCRIPT
// ==========================================


// ==========================================
// 1. HTML ELEMENTS
// ==========================================

const startInput = document.getElementById("start");
const destinationInput = document.getElementById("destination");

const searchButton = document.getElementById("searchBtn");

const startSuggestions = document.getElementById("startSuggestions");
const destinationSuggestions = document.getElementById("destinationSuggestions");

const results = document.getElementById("results");
const mapSection = document.getElementById("mapSection");


// ==========================================
// 2. CONFIGURATION
// ==========================================

const API_BASE = "http://127.0.0.1:5000";

let selectedMode = "car";

const modeButtons = document.querySelectorAll(".mode-btn");

const modeNames = {
    car: "Car",
    motorcycle: "Motorcycle",
    cycling: "Bicycle",
    walking: "Walking",
    bus: "Bus",
    metro: "Metro",
    bus_metro: "Bus + Metro",
    all: "All Transport"
};

const roadModes = ["car", "motorcycle", "cycling", "walking"];

let routeLayers = [];
let markers = [];

let startTimer;
let destinationTimer;

let startController;
let destinationController;


// ==========================================
// 3. INITIALIZE MAP
// ==========================================

if (typeof L === "undefined") {
    throw new Error("Leaflet did not load. Check your internet connection.");
}

const map = L.map("map").setView([17.3850, 78.4867], 12);

const cartoApiKey = window.CARTO_BASEMAPS_KEY || "";

L.tileLayer(
    `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoApiKey)}`,
    {
        attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
        maxZoom: 19
    }
).addTo(map);


// ==========================================
// 4. MAP VISIBILITY
// ==========================================

function showMap() {

    mapSection.hidden = false;

    requestAnimationFrame(() => {
        map.invalidateSize();
    });

}

function hideMap() {
    mapSection.hidden = true;
}

function clearOldRoutes() {

    [...routeLayers, ...markers].forEach(layer => {
        map.removeLayer(layer);
    });

    routeLayers = [];
    markers = [];

}


// ==========================================
// 5. TRANSPORT MODE SELECTION
// ==========================================

modeButtons.forEach(button => {

    button.addEventListener("click", function () {

        selectedMode = this.dataset.mode;

        modeButtons.forEach(btn => {
            btn.classList.remove("active");
        });

        this.classList.add("active");

        // Hide the previous map until the next search.
        hideMap();
        clearOldRoutes();

    });

});


// ==========================================
// 6. METRO STATION NAME NORMALIZATION
// ==========================================

function normalizeMetroStationName(name) {

    const key = name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

    const aliases = {
        "miyapur": "Miyapur",
        "miyapurmetro": "Miyapur",

        "jntuh": "JNTU College",
        "jntu": "JNTU College",

        "kphb": "KPHB Colony",
        "kphbcolony": "KPHB Colony",

        "kukatpally": "Kukatpally",

        "ameerpet": "Ameerpet",
        "ameerpetmetro": "Ameerpet",

        "srnagar": "S. R. Nagar",
        "erragadda": "Erragadda",

        "bharatnagar": "Bharat Nagar",
        "bharatnagara": "Bharat Nagar",

        "moosapet": "Moosapet",
        "musapet": "Moosapet",

        "newmarket": "New Market",
        "malakpet": "Malakpet",

        "mgbusstation": "M. G. Bus Station",

        "lbnagar": "L. B. Nagar",
        "lbnagara": "L. B. Nagar",
        "lbnagarstation": "L. B. Nagar",

        // HITEC City aliases
        "hiteccity": "HITEC City",
        "hitechcity": "HITEC City",
        "hiteccitymetro": "HITEC City"
    };

    return aliases[key] || name.trim();

}


// ==========================================
// 7. LOCATION AUTOCOMPLETE
// ==========================================

async function findLocations(input, suggestionBox, type) {

    const query = input.value.trim();

    suggestionBox.replaceChildren();

    if (!query) {
        return;
    }

    if (type === "start" && startController) {
        startController.abort();
    }

    if (type === "destination" && destinationController) {
        destinationController.abort();
    }

    const controller = new AbortController();

    if (type === "start") {
        startController = controller;
    } else {
        destinationController = controller;
    }

    const loading = document.createElement("p");
    loading.textContent = "Searching locations...";

    suggestionBox.appendChild(loading);

    try {

        const url = new URL("https://photon.komoot.io/api/");

        url.searchParams.set("q", query);
        url.searchParams.set("lat", "17.3850");
        url.searchParams.set("lon", "78.4867");
        url.searchParams.set("limit", "5");
        url.searchParams.set("lang", "en");

        const response = await fetch(url, {
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Location search failed");
        }

        const data = await response.json();

        if (input.value.trim() !== query) {
            return;
        }

        suggestionBox.replaceChildren();

        if (!data.features || data.features.length === 0) {
            suggestionBox.textContent = "No locations found.";
            return;
        }

        const heading = document.createElement("p");
        heading.className = "suggestion-heading";
        heading.textContent = "Select your location:";

        suggestionBox.appendChild(heading);

        data.features.forEach(feature => {

            const p = feature.properties;

            const locationParts = [
                p.name,
                p.suburb,
                p.district,
                p.city,
                p.state
            ].filter(Boolean);

            const locationName = [...new Set(locationParts)].join(", ");

            if (!locationName) {
                return;
            }

            const option = document.createElement("button");

            option.type = "button";
            option.className = "suggestion-option";
            option.textContent = locationName;

            option.addEventListener("click", () => {

                input.value = locationName;

                suggestionBox.replaceChildren();

                const selected = document.createElement("p");
                selected.className = "selected-location";
                selected.textContent = "✓ Location selected";

                suggestionBox.appendChild(selected);

            });

            suggestionBox.appendChild(option);

        });

    } catch (error) {

        if (error.name !== "AbortError") {

            suggestionBox.textContent = "Unable to load suggestions.";

            console.error("Location search error:", error);

        }

    }

}


// ==========================================
// 8. AUTOCOMPLETE INPUT EVENTS
// ==========================================

startInput.addEventListener("input", function () {

    clearTimeout(startTimer);

    if (startController) {
        startController.abort();
    }

    startSuggestions.replaceChildren();

    startTimer = setTimeout(() => {

        findLocations(
            startInput,
            startSuggestions,
            "start"
        );

    }, 400);

});


destinationInput.addEventListener("input", function () {

    clearTimeout(destinationTimer);

    if (destinationController) {
        destinationController.abort();
    }

    destinationSuggestions.replaceChildren();

    destinationTimer = setTimeout(() => {

        findLocations(
            destinationInput,
            destinationSuggestions,
            "destination"
        );

    }, 400);

});


// ==========================================
// 9. ENTER KEY LOCATION SELECTION
// ==========================================

function selectFirstSuggestion(input, suggestionBox) {

    const firstOption = suggestionBox.querySelector(".suggestion-option");

    if (firstOption) {
        firstOption.click();
        return true;
    }

    return false;

}

startInput.addEventListener("keydown", function (event) {

    if (event.key === "Enter") {

        if (selectFirstSuggestion(startInput, startSuggestions)) {
            event.preventDefault();
        }

    }

});

destinationInput.addEventListener("keydown", function (event) {

    if (event.key === "Enter") {

        if (selectFirstSuggestion(destinationInput, destinationSuggestions)) {
            event.preventDefault();
        }

    }

});


// ==========================================
// 10. SHOW MESSAGE
// ==========================================

function showMessage(message) {

    results.replaceChildren();

    const heading = document.createElement("h2");
    heading.textContent = "Journey Planner";

    const paragraph = document.createElement("p");
    paragraph.textContent = message;

    results.append(heading, paragraph);

}
// ==========================================
// 11. DRAW METRO ROUTE / TRANSFER LEGS
// ==========================================

async function drawMetroLeg(metroLeg, lineColor) {

    const response = await fetch(
        `${API_BASE}/api/transit/trip-stops`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                transport: "metro",
                trip_id: metroLeg.trip_id
            })
        }
    );

    const data = await response.json();

    if (!response.ok || !data.trip || !data.trip.stops) {
        throw new Error(
            data.error || "Unable to load Metro station sequence."
        );
    }

    const allStops = data.trip.stops;

    const originIndex = allStops.findIndex(
        stop => stop.stop_id === metroLeg.origin_platform_id
    );

    const destinationIndex = allStops.findIndex(
        stop => stop.stop_id === metroLeg.destination_platform_id
    );

    if (
        originIndex === -1 ||
        destinationIndex === -1 ||
        originIndex >= destinationIndex
    ) {
        throw new Error("Metro station sequence could not be matched.");
    }

    const journeyStops = allStops.slice(
        originIndex,
        destinationIndex + 1
    );

    const validStops = journeyStops.filter(stop =>
        Number.isFinite(Number(stop.latitude)) &&
        Number.isFinite(Number(stop.longitude))
    );

    if (validStops.length < 2) {
        throw new Error("Metro station coordinates are unavailable.");
    }

    const coordinates = validStops.map(stop => [
        Number(stop.latitude),
        Number(stop.longitude)
    ]);

    const metroLine = L.polyline(coordinates, {
        color: lineColor,
        weight: 7,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round"
    }).addTo(map);

    routeLayers.push(metroLine);

    validStops.forEach((stop, index) => {

        const isEndpoint =
            index === 0 || index === validStops.length - 1;

        const marker = L.circleMarker(
            [
                Number(stop.latitude),
                Number(stop.longitude)
            ],
            {
                radius: isEndpoint ? 8 : 5,
                color: lineColor,
                fillColor: "#ffffff",
                fillOpacity: 1,
                weight: 3
            }
        ).addTo(map);

        marker.bindTooltip(stop.stop_name);

        marker.bindPopup(
            `<strong>${stop.stop_name}</strong><br>` +
            (isEndpoint ? "Journey station" : "Metro station")
        );

        markers.push(marker);

    });

    return metroLine;

}


// Draw a direct Metro journey.
async function drawMetroRoute(metroJourney) {

    const line = await drawMetroLeg(metroJourney, "#e11d48");

    map.fitBounds(line.getBounds(), {
        padding: [40, 40]
    });

}


// Draw both legs of a one-transfer journey.
async function drawMetroTransferRoute(journey) {

    if (!journey.legs || journey.legs.length !== 2) {
        throw new Error("The two Metro journey legs were not received.");
    }

    const firstLeg = journey.legs[0];
    const secondLeg = journey.legs[1];

    // First leg: Red.
    const firstLine = await drawMetroLeg(
        firstLeg,
        "#e11d48"
    );

    // Second leg: Blue.
    const secondLine = await drawMetroLeg(
        secondLeg,
        "#2563eb"
    );

    const combinedBounds = L.featureGroup([
        firstLine,
        secondLine
    ]);

    map.fitBounds(combinedBounds.getBounds(), {
        padding: [40, 40]
    });

}


// ==========================================
// 12. DIRECT METRO JOURNEY CARD
// ==========================================

function createMetroJourneyCard(metroJourney, index) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");

    title.textContent =
        metroJourney.route_name || "Metro Journey";

    const line = document.createElement("p");

    line.textContent =
        "Line: " + (metroJourney.route_id || "Metro");

    const times = document.createElement("div");
    times.className = "route-details";

    const departureBox = document.createElement("div");

    const departureValue = document.createElement("h2");
    departureValue.textContent =
        metroJourney.departure_time || "--:--";

    const departureLabel = document.createElement("p");
    departureLabel.textContent = "Departure";

    departureBox.append(departureValue, departureLabel);

    const arrivalBox = document.createElement("div");

    const arrivalValue = document.createElement("h2");
    arrivalValue.textContent =
        metroJourney.arrival_time || "--:--";

    const arrivalLabel = document.createElement("p");
    arrivalLabel.textContent = "Arrival";

    arrivalBox.append(arrivalValue, arrivalLabel);

    times.append(departureBox, arrivalBox);

    const duration = document.createElement("p");

    duration.textContent =
        "Estimated journey: " +
        Number(metroJourney.duration_minutes).toFixed(1) +
        " minutes";

    const stops = document.createElement("p");

    stops.textContent =
        "Stops: " +
        (metroJourney.stops_count ?? "Not available");

    const platform = document.createElement("p");

    platform.textContent =
        "Platform: " +
        (metroJourney.origin_platform_id || "Not specified");

    const headsign = document.createElement("p");

    headsign.textContent =
        "Train destination: " +
        (metroJourney.trip_headsign || "Not specified");

    const selectionText = document.createElement("p");

    selectionText.className = "selection-text";
    selectionText.textContent = "Click to show this journey on the map";

    card.append(
        title,
        line,
        times,
        duration,
        stops,
        platform,
        headsign,
        selectionText
    );

    return card;

}


// ==========================================
// 13. ONE-TRANSFER METRO JOURNEY CARD
// ==========================================

function createMetroTransferCard(journey) {

    const card = document.createElement("div");
    card.className = "route-card";

    const title = document.createElement("h3");
    title.textContent = "Metro Journey – 1 Interchange";

    const interchange = document.createElement("p");
    interchange.textContent =
        "Change train at: " +
        (journey.interchange || "Interchange station");

    const routeDetails = document.createElement("div");
    routeDetails.className = "route-details";

    const departureBox = document.createElement("div");

    const departureValue = document.createElement("h2");
    departureValue.textContent = journey.departure_time || "--:--";

    const departureLabel = document.createElement("p");
    departureLabel.textContent = "Departure";

    departureBox.append(departureValue, departureLabel);

    const arrivalBox = document.createElement("div");

    const arrivalValue = document.createElement("h2");
    arrivalValue.textContent = journey.arrival_time || "--:--";

    const arrivalLabel = document.createElement("p");
    arrivalLabel.textContent = "Arrival";

    arrivalBox.append(arrivalValue, arrivalLabel);

    routeDetails.append(departureBox, arrivalBox);

    const duration = document.createElement("p");
    duration.textContent =
        "Total journey: " +
        Number(journey.duration_minutes).toFixed(1) +
        " minutes";

    const wait = document.createElement("p");
    wait.textContent =
        "Estimated transfer waiting time: " +
        Number(journey.transfer_wait_minutes || 0).toFixed(1) +
        " minutes";

    const legHeading = document.createElement("h4");
    legHeading.textContent = "Journey details";

    const legsList = document.createElement("div");

    (journey.legs || []).forEach((leg, index) => {

        const legInfo = document.createElement("p");

        legInfo.textContent =
            `Leg ${index + 1}: ${leg.route_name || "Metro"} | ` +
            `${leg.departure_time} → ${leg.arrival_time}`;

        legsList.appendChild(legInfo);

    });

    const selectionText = document.createElement("p");
    selectionText.className = "selection-text";
    selectionText.textContent =
        "Click to show both Metro lines on the map";

    card.append(
        title,
        interchange,
        routeDetails,
        duration,
        wait,
        legHeading,
        legsList,
        selectionText
    );

    return card;

}


// ==========================================
// 14. SEARCH METRO JOURNEYS
// ==========================================

async function searchMetro(start, destination) {

    searchButton.disabled = true;
    searchButton.textContent = "Finding Metro Journeys...";

    clearOldRoutes();
    hideMap();

    results.textContent = "Checking the Metro timetable...";

    try {

        const metroOrigin = normalizeMetroStationName(start);
        const metroDestination = normalizeMetroStationName(destination);

        // First, search for direct Metro journeys.
        const directResponse = await fetch(
            `${API_BASE}/api/transit/metro-journeys`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    origin: metroOrigin,
                    destination: metroDestination
                })
            }
        );

        const directData = await directResponse.json();

        if (!directResponse.ok) {
            throw new Error(
                directData.error || "Metro journey search failed."
            );
        }

        let journeys = directData.journeys || [];
        let isTransferJourney = false;
        let dataNote = directData.data_note || "";

        // If no direct journey exists, search for one transfer.
        if (journeys.length === 0) {

            results.textContent =
                "No direct Metro journey found. Checking interchange routes...";

            const transferResponse = await fetch(
                `${API_BASE}/api/transit/metro-transfer-journeys`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        origin: metroOrigin,
                        destination: metroDestination
                    })
                }
            );

            const transferData = await transferResponse.json();

            if (!transferResponse.ok) {
                throw new Error(
                    transferData.error || "Metro transfer search failed."
                );
            }

            journeys = transferData.journeys || [];
            isTransferJourney = true;
            dataNote = transferData.data_note || "";

        }

        results.replaceChildren();

        const heading = document.createElement("h2");

        heading.textContent = isTransferJourney
            ? "Metro Journeys with Interchange"
            : "Direct Metro Journeys";

        const journeyText = document.createElement("p");
        journeyText.className = "journey-text";
        journeyText.textContent =
            metroOrigin + " → " + metroDestination;

        const modeHeading = document.createElement("p");
        modeHeading.textContent = "Travel Mode: Metro";
        modeHeading.style.marginBottom = "15px";
        modeHeading.style.color = "#0d9488";
        modeHeading.style.fontWeight = "bold";

        results.append(heading, journeyText, modeHeading);

        if (journeys.length === 0) {

            const emptyMessage = document.createElement("p");

            emptyMessage.textContent =
                "No Metro journeys were found for these stations.";

            results.appendChild(emptyMessage);

            hideMap();
            return;

        }

        const count = document.createElement("p");

        count.textContent =
            journeys.length +
            (isTransferJourney
                ? " one-transfer journeys found"
                : " direct journeys found");

        results.appendChild(count);

        const metroCards = [];

        journeys.forEach((metroJourney, index) => {

            const card = isTransferJourney
                ? createMetroTransferCard(metroJourney)
                : createMetroJourneyCard(metroJourney, index);

            results.appendChild(card);
            metroCards.push(card);

            card.addEventListener("click", async function () {

                metroCards.forEach((otherCard, cardIndex) => {

                    otherCard.classList.toggle(
                        "selected",
                        cardIndex === index
                    );

                    const text = otherCard.querySelector(".selection-text");

                    text.textContent =
                        cardIndex === index
                            ? "✓ Selected Metro journey"
                            : "Click to show this journey on the map";

                });

                clearOldRoutes();
                showMap();

                try {

                    if (isTransferJourney) {
                        await drawMetroTransferRoute(metroJourney);
                    } else {
                        await drawMetroRoute(metroJourney);
                    }

                } catch (mapError) {

                    console.error("Metro map error:", mapError);

                    const errorNote = document.createElement("p");

                    errorNote.textContent =
                        "Metro journey found, but the map could not be drawn: " +
                        mapError.message;

                    errorNote.style.color = "#be123c";
                    results.appendChild(errorNote);

                }

            });

        });

        if (dataNote) {

            const note = document.createElement("p");

            note.textContent = dataNote;
            note.style.fontSize = "13px";
            note.style.color = "#64748b";
            note.style.marginTop = "12px";

            results.appendChild(note);

        }

        // Automatically select the first available journey.
        metroCards[0].click();

    } catch (error) {

        hideMap();

        showMessage("Metro search error: " + error.message);

        console.error("Metro journey search error:", error);

    } finally {

        searchButton.disabled = false;
        searchButton.textContent = "Search Routes";

    }

}
// ==========================================
// 15. SEARCH ROAD ROUTES
// ==========================================

async function searchRoadRoutes(start, destination) {

    searchButton.disabled = true;
    searchButton.textContent = "Finding Routes...";

    clearOldRoutes();
    hideMap();

    results.textContent = "Calculating your routes...";

    try {

        const response = await fetch(
            `${API_BASE}/api/directions`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    start: start,
                    destination: destination,
                    mode: selectedMode
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Route search failed");
        }

        if (!data.routes || data.routes.length === 0) {

            showMessage("No routes found.");
            return;

        }

        showMap();

        results.replaceChildren();

        // Find fastest route.
        const fastestIndex = data.routes.reduce(
            (best, route, index, routes) =>
                route.duration_minutes < routes[best].duration_minutes
                    ? index : best,
            0
        );

        // Find shortest route.
        const shortestIndex = data.routes.reduce(
            (best, route, index, routes) =>
                route.distance_km < routes[best].distance_km
                    ? index : best,
            0
        );

        const heading = document.createElement("h2");
        heading.textContent = "Your Journey";

        const journey = document.createElement("p");
        journey.className = "journey-text";
        journey.textContent = start + " → " + destination;

        const modeHeading = document.createElement("p");

        modeHeading.textContent =
            "Travel Mode: " + modeNames[selectedMode];

        modeHeading.style.marginBottom = "15px";
        modeHeading.style.color = "#0d9488";
        modeHeading.style.fontWeight = "bold";

        const routeHeading = document.createElement("h3");

        routeHeading.textContent = "Compare Routes";
        routeHeading.className = "route-heading";

        results.append(
            heading,
            journey,
            modeHeading,
            routeHeading
        );

        const routeCards = [];
        const routeGeoLayers = [];

        data.routes.forEach((route, index) => {

            const card = document.createElement("div");
            card.className = "route-card";

            const titleRow = document.createElement("div");
            titleRow.className = "route-title-row";

            const title = document.createElement("h3");
            title.textContent = "Route " + route.route_number;

            const badges = document.createElement("div");
            badges.className = "route-badges";

            if (index === fastestIndex) {

                const badge = document.createElement("span");

                badge.className = "route-badge fastest";
                badge.textContent = "Fastest";

                badges.appendChild(badge);

            }

            if (index === shortestIndex) {

                const badge = document.createElement("span");

                badge.className = "route-badge shortest";
                badge.textContent = "Shortest";

                badges.appendChild(badge);

            }

            titleRow.append(title, badges);

            const details = document.createElement("div");
            details.className = "route-details";

            const distanceBox = document.createElement("div");

            const distanceValue = document.createElement("h2");
            distanceValue.textContent = route.distance_km + " km";

            const distanceLabel = document.createElement("p");
            distanceLabel.textContent = "Distance";

            distanceBox.append(distanceValue, distanceLabel);

            const durationBox = document.createElement("div");

            const durationValue = document.createElement("h2");
            durationValue.textContent = route.duration_minutes + " min";

            const durationLabel = document.createElement("p");
            durationLabel.textContent = "Estimated time";

            durationBox.append(durationValue, durationLabel);

            details.append(distanceBox, durationBox);

            const selectionText = document.createElement("p");

            selectionText.className = "selection-text";
            selectionText.textContent = "Click to select this route";

            card.append(titleRow, details, selectionText);

            results.appendChild(card);

            routeCards.push(card);

            // Draw route on the map.
            const routeLayer = L.geoJSON(route.geometry, {

                style: {
                    color: "#94a3b8",
                    weight: 5,
                    opacity: 0.6
                }

            }).addTo(map);

            routeLayers.push(routeLayer);
            routeGeoLayers.push(routeLayer);

            // Select route when card is clicked.
            card.addEventListener("click", function () {

                routeCards.forEach((otherCard, cardIndex) => {

                    otherCard.classList.toggle(
                        "selected",
                        cardIndex === index
                    );

                    otherCard.querySelector(".selection-text").textContent =
                        cardIndex === index
                            ? "✓ Selected Route"
                            : "Click to select this route";

                });

                routeGeoLayers.forEach((layer, layerIndex) => {

                    layer.setStyle({

                        color: layerIndex === index
                            ? "#0d9488"
                            : "#94a3b8",

                        weight: layerIndex === index ? 7 : 4,

                        opacity: layerIndex === index ? 1 : 0.45

                    });

                });

                map.fitBounds(routeLayer.getBounds(), {
                    padding: [40, 40]
                });

            });

        });

        // Add starting point and destination markers.
        const startMarker = L.marker([
            data.start.latitude,
            data.start.longitude
        ]).bindPopup("Starting Point: " + start);

        const destinationMarker = L.marker([
            data.destination.latitude,
            data.destination.longitude
        ]).bindPopup("Destination: " + destination);

        startMarker.addTo(map);
        destinationMarker.addTo(map);

        markers.push(startMarker, destinationMarker);

        // Automatically select the first route.
        if (routeCards.length > 0) {
            routeCards[0].click();
        }

        if (data.time_note) {

            const note = document.createElement("p");

            note.textContent = data.time_note;
            note.style.fontSize = "13px";
            note.style.color = "#64748b";
            note.style.marginTop = "12px";

            results.appendChild(note);

        }

    } catch (error) {

        hideMap();

        showMessage("Route search error: " + error.message);

        console.error("Route search error:", error);

    } finally {

        searchButton.disabled = false;
        searchButton.textContent = "Search Routes";

    }

}


// ==========================================
// 16. MAIN SEARCH BUTTON
// ==========================================

searchButton.addEventListener("click", async function () {

    const start = startInput.value.trim();
    const destination = destinationInput.value.trim();

    if (!start || !destination) {

        alert("Please enter both locations.");
        return;

    }

    if (start.toLowerCase() === destination.toLowerCase()) {

        alert("Starting location and destination cannot be the same.");
        return;

    }

    // Hide the previous map before a new search.
    hideMap();
    clearOldRoutes();

    // Metro search.
    if (selectedMode === "metro") {

        await searchMetro(start, destination);

        return;

    }

    // Other transport modes not connected yet.
    if (!roadModes.includes(selectedMode)) {

        const messages = {

            bus:
                "Bus journey planning is not connected yet. We need to validate the bus timetable and build the complete bus journey planner.",

            bus_metro:
                "Combined Bus + Metro journey planning is not connected yet. We need to build the transfer and connection logic.",

            all:
                "All Transport journey comparison is not connected yet. We need to combine the available road and public transport journeys."

        };

        showMessage(
            messages[selectedMode] ||
            "This transport mode is not available yet."
        );

        return;

    }

    // Road route search.
    await searchRoadRoutes(start, destination);

});


// ==========================================
// END OF SMART ROUTE PLANNER
// ==========================================