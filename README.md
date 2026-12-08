# EventSphere – Smart Event Planner

## Project Overview

EventSphere is a Smart Event Planner application designed to simplify event planning and management. It provides a centralized platform to manage events, venues, attendees, resources, vendors, budgets and reports.

The application helps event organizers coordinate event activities, monitor expenses and improve planning efficiency.

## Key Features

- **User Authentication:** Login functionality for accessing the application.
- **Event Management:** Create, view and manage events.
- **Venue Management:** Manage venues, availability and capacity.
- **Attendee Management:** Register attendees and manage their details.
- **Digital Ticketing:** Generate QR-code-based tickets and verify attendance.
- **Resource Optimization:** Monitor resource availability and utilization.
- **Vendor Management:** Manage vendors and event assignments.
- **Budget Management:** Track event budgets, expenses and sponsorship revenue.
- **Reports:** Generate event, attendee and budget reports.
- **Operational Forecasting:** Estimate attendance and equipment requirements.
- **Notifications:** Support event-related email notifications.

## Technologies Used

### Frontend
- HTML
- CSS
- JavaScript
- Chart.js
- jsPDF
- HTML5 QR Code

### Backend
- Python
- Django
- Django REST Framework

### Database
- MySQL

### Development and Testing Tools
- Visual Studio Code
- Git and GitHub
- Postman
- Apache JMeter

## Project Structure

```text
EventSphere/
│
├── backend/
│   ├── eventsphere/
│   ├── venues/
│   ├── tickets/
│   ├── manage.py
│   └── requirements.txt
│
├── postman/
├── index.html
├── script.js
├── style.css
├── .gitignore
└── README.md
```

## Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/snehasiri83/EventSphere.git
```

### 2. Navigate to the Backend Folder

```bash
cd EventSphere/backend
```

### 3. Create a Virtual Environment

```bash
python -m venv venv
```

### 4. Activate the Virtual Environment

For Windows:

```bash
venv\Scripts\activate
```

### 5. Install Dependencies

```bash
pip install -r requirements.txt
```

### 6. Configure Environment Variables

Create a `.env` file inside the backend folder and configure the required Django secret key and database settings.

Do not upload the `.env` file or expose passwords and secret keys on GitHub.

### 7. Run Database Migrations

```bash
python manage.py migrate
```

### 8. Start the Backend Server

```bash
python manage.py runserver
```

Backend API:

`http://127.0.0.1:8000/api/`

### 9. Run the Frontend

Open the project's `index.html` file using the VS Code Live Server extension.

## Testing

The project includes API testing and performance testing activities using:

- Postman for API testing.
- Apache JMeter for performance and load testing.

## GitHub Repository

[EventSphere – Smart Event Planner](https://github.com/snehasiri83/EventSphere)

**Note:** This repository is private.

## Project Objective

The main objective of EventSphere is to provide an integrated platform for efficient event planning, resource management, attendee registration, budget tracking and operational forecasting.