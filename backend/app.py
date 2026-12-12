
from flask import Flask, jsonify, request
from flask_cors import CORS

# Create Flask application
app = Flask(__name__)

# Allow frontend communication
CORS(app)


# Home route
@app.route("/")
def home():
    return jsonify({
        "message": "Welcome to Smart Route Planner!",
        "status": "Backend is running successfully"
    })


# Receive route search requests
@app.route("/api/route", methods=["POST"])
def search_route():

    # Receive data from frontend
    data = request.get_json()

    start = data.get("start", "").strip()
    destination = data.get("destination", "").strip()

    # Validate locations
    if not start or not destination:
        return jsonify({
            "error": "Both locations are required"
        }), 400

    # Send response
    return jsonify({
        "message": "Locations received successfully!",
        "start": start,
        "destination": destination,
        "status": "Ready for route calculation"
    })


if __name__ == "__main__":
    app.run(debug=True)
