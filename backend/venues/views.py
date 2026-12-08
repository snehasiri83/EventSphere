
import json
import re
from django.contrib.auth.decorators import login_required

from datetime import date, time
from decimal import Decimal, InvalidOperation

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from django.db import IntegrityError, transaction
from django.db.models import Count, Q,Sum
from django.core.validators import validate_email
from django.core.exceptions import ValidationError

from .models import (Event, Venue, Resource, Attendee,DigitalTicket,AttendanceRecord,Vendor, VendorAssignment,Expense, Sponsorship,ResourceAssignment,
       Notification,              
)
from .notifications import (
    send_attendee_registration_email,
    send_expense_approval_email,
    send_event_reminder_email,
)
def api_login_required(view_func):
    def wrapper(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return JsonResponse(
                {
                    "success": False,
                    "message": "Please log in to access this API."
                },
                status=401
            )

        return view_func(request, *args, **kwargs)

    return wrapper
from django.contrib.auth import authenticate, login, logout

@csrf_exempt
def api_login(request):
    
    if request.method != "POST":
        return JsonResponse(
            {"success": False, "message": "POST method required."},
            status=405
        )

    try:
        data = json.loads(request.body)

        username = data.get("username", "").strip()
        password = data.get("password", "")

        user = authenticate(
            request,
            username=username,
            password=password
        )

        if user is None:
            return JsonResponse({
                "success": False,
                "message": "Invalid username or password."
            }, status=401)

        login(request, user)

        return JsonResponse({
            "success": True,
            "message": "Login successful.",
            "username": user.username
        })

    except (json.JSONDecodeError, AttributeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid login data."
        }, status=400)
def check_booking_conflict(venue_id, event_date, start_time, end_time, exclude_event_id=None):
    if not start_time or not end_time:
        return False

    if start_time >= end_time:
        return True

    bookings = Event.objects.filter(
        venue_id=venue_id,
        date=event_date,
    ).exclude(status__in=["Cancelled", "Completed"])
    checkbookings = bookings.exclude(start_time__isnull=True).exclude(
        end_time__isnull=True
    )

    if exclude_event_id is not None:
        bookings = bookings.exclude(id=exclude_event_id)

    return bookings.filter(
        start_time__lt=end_time,
        end_time__gt=start_time,
    ).exists()
@csrf_exempt
def api_logout(request):
    if request.method != "POST":
        return JsonResponse({
            "success": False,
            "message": "POST method required."
        }, status=405)

    logout(request)

    return JsonResponse({
        "success": True,
        "message": "Logout successful."
    })
@csrf_exempt
@api_login_required
def event_list(request):
    if request.method == "POST":
        return event_create(request)

    elif request.method == "GET":
        events = Event.objects.select_related("venue").all()

        data = []
        for event in events:
            data.append({
                "id": event.id,
                "name": event.name,
                "event_type": event.event_type,
                "date": event.date.isoformat(),

                "start_time": (
                  event.start_time.strftime("%H:%M")
                 if event.start_time else None
                 ),
              "end_time": (
               event.end_time.strftime("%H:%M")
               if event.end_time else None
                ),
                "expected_attendees": event.expected_attendees,
                "budget": float(event.budget),
                "status": event.status,
                "venue_id": event.venue_id,
                "venue": event.venue.name if event.venue else None,
            })

        return JsonResponse(data, safe=False)

    return JsonResponse(
        {"error": "Method not allowed"},
        status=405
    )

   


@csrf_exempt
@api_login_required
def venue_list(request):
    if request.method == "GET":
        venues = Venue.objects.all()

        data = []
        for venue in venues:
            data.append({
                "id": venue.id,
                "name": venue.name,
                "location": venue.location,
                "capacity": venue.capacity,
                "cost_per_day": float(venue.cost_per_day),
                "availability": venue.availability,
                "description": venue.description,
            })

        return JsonResponse(data, safe=False)

    elif request.method == "POST":
        try:
            import json
            from decimal import Decimal, InvalidOperation

            data = json.loads(request.body)

            name = data.get("name", "").strip()
            location = data.get("location", "").strip()
            capacity = int(data.get("capacity", 0))
            cost_per_day = Decimal(str(data.get("cost_per_day", 0)))
            availability = data.get("availability", "Available")
            description = data.get("description", "").strip()

            if not name or not location:
                return JsonResponse(
                    {"error": "Venue name and location are required."},
                    status=400
                )

            if capacity < 1:
                return JsonResponse(
                    {"error": "Capacity must be a positive whole number."},
                    status=400
                )

            if cost_per_day < 0:
                return JsonResponse(
                    {"error": "Cost cannot be negative."},
                    status=400
                )

            venue = Venue.objects.create(
                name=name,
                location=location,
                capacity=capacity,
                cost_per_day=cost_per_day,
                availability=availability,
                description=description,
            )

            return JsonResponse({
                "message": "Venue added successfully.",
                "id": venue.id,
                "name": venue.name,
                "location": venue.location,
                "capacity": venue.capacity,
                "cost_per_day": float(venue.cost_per_day),
                "availability": venue.availability,
                "description": venue.description,
            }, status=201)

        except (ValueError, TypeError, InvalidOperation):
            return JsonResponse(
                {"error": "Please enter valid capacity and cost values."},
                status=400
            )
        except Exception as error:
            return JsonResponse(
                {"error": str(error)},
                status=400
            )

    return JsonResponse(
        {"error": "Method not allowed."},
        status=405
    )
@api_login_required
@csrf_exempt
def venue_detail(request, venue_id):
    try:
        venue =Venue.objects.get(id=venue_id)
    except Venue.DoesNotExist:
        return JsonResponse({"error": "Venue not found"}, status=404)

    if request.method == "PUT":
        try:
            data = json.loads(request.body)

            capacity = int(data.get("capacity", venue.capacity))
            cost_per_day = Decimal(
                str(data.get("cost_per_day", venue.cost_per_day))
            )

            if capacity < 1 or cost_per_day < 0:
                return JsonResponse(
                    {"error": "Capacity must be at least 1 and cost cannot be negative."},
                    status=400,
                )

            venue.name = data.get("name", venue.name).strip()
            venue.location = data.get("location", venue.location).strip()
            venue.capacity = capacity
            venue.cost_per_day = cost_per_day
            venue.availability = data.get("availability", venue.availability)
            venue.description = data.get("description", venue.description)

            venue.save()

            return JsonResponse({"message": "Venue updated successfully"})

        except (ValueError, TypeError, InvalidOperation, json.JSONDecodeError):
            return JsonResponse(
                {"error": "Invalid venue data."},
                status=400,
            )

    if request.method == "DELETE":
        try:
            venue.delete()
            return JsonResponse({"message": "Venue deleted successfully"})
        except Exception:
            return JsonResponse(
                {"error": "This venue could not be deleted. It may be linked to an event."},
                status=400,
            )

    return JsonResponse({"error": "Method not allowed"}, status=405)



@csrf_exempt
def event_create(request):
    if request.method != "POST":
        return JsonResponse(
            {"error": "Method not allowed"},
            status=405
        )

    try:
        data = json.loads(request.body)

        # Get the selected venue
        venue = Venue.objects.get(id=data["venue_id"])

        # Validate venue availability
        if venue.availability != "Available":
            return JsonResponse(
                {"error": "This venue is currently unavailable for booking."},
                status=400
            )

        # Validate required fields
        if not data.get("name", "").strip():
            return JsonResponse(
                {"error": "Event name is required."},
                status=400
            )

        if not data.get("event_type"):
            return JsonResponse(
                {"error": "Event type is required."},
                status=400
            )

        # Validate attendee count
        expected_attendees = int(
            data.get("expected_attendees", 0)
        )

        if expected_attendees < 0:
            return JsonResponse(
                {"error": "Expected attendees cannot be negative."},
                status=400
            )

        if expected_attendees > venue.capacity:
            return JsonResponse(
                {
                    "error": (
                        f"Venue capacity exceeded. Maximum capacity is "
                        f"{venue.capacity}, but {expected_attendees} "
                        f"attendees were entered."
                    )
                },
                status=400
            )

        # Read booking date and times
        start_time = time.fromisoformat(data["start_time"])
        end_time = time.fromisoformat(data["end_time"])
        event_date = date.fromisoformat(data["date"])
        # Validate that event date is not in the past
        if event_date < date.today():
            return JsonResponse(
                {"error": "Event date cannot be in the past."},
                status=400
            )

        # Validate scheduling
        if start_time >= end_time:
            return JsonResponse(
                {"error": "End time must be later than start time."},
                status=400
            )

        # Check for booking conflicts
        conflict = check_booking_conflict(
            venue.id,
            event_date,
            start_time,
            end_time
        )

        if conflict:
            return JsonResponse(
                {
                    "error": (
                        "This venue is already booked during that time."
                    )
                },
                status=409
            )

        # Validate budget
        budget = Decimal(str(data.get("budget", 0)))

        if not budget.is_finite() or budget < 0:
            return JsonResponse(
                {"error": "Budget cannot be negative or invalid."},
                status=400
            )

        # Save event only after validation succeeds
        event = Event.objects.create(
            name=data["name"].strip(),
            event_type=data["event_type"],
            date=event_date,
            start_time=start_time,
            end_time=end_time,
            expected_attendees=expected_attendees,
            budget=budget,
            status=data.get("status", "Planned"),
            venue=venue
        )

        return JsonResponse(
            {
                "message": "Event created successfully",
                "id": event.id
            },
            status=201
        )

    except (ValueError, TypeError, KeyError, InvalidOperation):
        return JsonResponse(
            {"error": "Invalid event data. Please check the entered values."},
            status=400
        )

    except Venue.DoesNotExist:
        return JsonResponse(
            {"error": "Selected venue does not exist."},
            status=400
        )



@csrf_exempt

def event_detail(request, event_id):
    try:
        event = Event.objects.get(id=event_id)
    except Event.DoesNotExist:
        return JsonResponse(
            {"error": "Event not found"},
            status=404
        )
        # GET: Retrieve one event
    if request.method == "GET":
        data = {
            "id": event.id,
            "name": event.name,
            "event_type": event.event_type,
            "date": event.date.isoformat(),
            "start_time": (
                event.start_time.strftime("%H:%M")
                if event.start_time else None
            ),
            "end_time": (
                event.end_time.strftime("%H:%M")
                if event.end_time else None
            ),
            "expected_attendees": event.expected_attendees,
            "budget": float(event.budget),
            "status": event.status,
            "venue_id": event.venue_id,
            "venue": event.venue.name if event.venue else None,
        }

        return JsonResponse(data)
    

    if request.method == "PUT":
        try:
            data = json.loads(request.body)

            # Read updated event details
            new_date = date.fromisoformat(
                data.get("date", event.date.isoformat())
            )
            # Validate updated event date
            if new_date < date.today():
                        return JsonResponse(
        {"error": "Event date cannot be in the past."},
        status=400
    )
           
            new_venue_id = int(
                data.get("venue_id", event.venue_id)
            )

            new_venue = Venue.objects.get(id=new_venue_id)

            new_expected_attendees = int(
                data.get(
                    "expected_attendees",
                    event.expected_attendees
                )
            )

            # Validate attendee count
            if new_expected_attendees < 0:
                return JsonResponse(
                    {
                        "error": (
                            "Expected attendees cannot be negative."
                        )
                    },
                    status=400,
                )

            if new_expected_attendees > new_venue.capacity:
                return JsonResponse(
                    {
                        "error": (
                            f"Venue capacity exceeded. Maximum capacity is "
                            f"{new_venue.capacity}, but "
                            f"{new_expected_attendees} attendees "
                            f"were entered."
                        )
                    },
                    status=400,
                )

            # Read updated times
            new_start_time = (
                time.fromisoformat(data["start_time"])
                if data.get("start_time")
                else event.start_time
            )

            new_end_time = (
                time.fromisoformat(data["end_time"])
                if data.get("end_time")
                else event.end_time
            )

            # Validate times and booking conflicts
            if new_start_time and new_end_time:
                if new_start_time >= new_end_time:
                    return JsonResponse(
                        {
                            "error": (
                                "End time must be later than start time."
                            )
                        },
                        status=400,
                    )

                if check_booking_conflict(
                    new_venue_id,
                    new_date,
                    new_start_time,
                    new_end_time,
                    exclude_event_id=event.id,
                ):
                    return JsonResponse(
                        {
                            "error": (
                                "This venue is already booked "
                                "during that time."
                            )
                        },
                        status=409,
                    )

            # Update event fields
            if "name" in data:
                event.name = data["name"].strip()

            if "event_type" in data:
                event.event_type = data["event_type"]

            event.date = new_date
            event.start_time = new_start_time
            event.end_time = new_end_time
            event.expected_attendees = new_expected_attendees
            event.venue = new_venue

            if "budget" in data:
                event.budget = Decimal(str(data["budget"]))

            if "status" in data:
                event.status = data["status"]

            event.save()

            return JsonResponse(
                {"message": "Event updated successfully"}
            )

        except (
            ValueError,
            TypeError,
            KeyError,
            InvalidOperation
        ):
            return JsonResponse(
                {"error": "Invalid event data"},
                status=400
            )

        except Venue.DoesNotExist:
            return JsonResponse(
                {"error": "Selected venue does not exist"},
                status=400
            )

    if request.method == "DELETE":
        event.delete()

        return JsonResponse(
            {"message": "Event deleted successfully"}
        )

    return JsonResponse(
        {"error": "Method not allowed"},
        status=405
    )


@csrf_exempt
def resource_detail(request, resource_id):
    try:
        resource = Resource.objects.get(id=resource_id)
    except Resource.DoesNotExist:
        return JsonResponse({"error": "Resource not found"}, status=404)

    if request.method == "PUT":
        try:
            body = json.loads(request.body)

            total = int(body.get("total_quantity", resource.total_quantity))
            available = int(
                body.get("available_quantity", resource.available_quantity)
            )

            if total < 1 or available < 0 or available > total:
                return JsonResponse(
                    {"error": "Check the total and available quantities."},
                    status=400,
                )

            resource.name = body.get("name", resource.name)
            resource.category = body.get("category", resource.category)
            resource.total_quantity = total
            resource.available_quantity = available
            resource.availability = body.get(
                "availability", resource.availability
            )
            resource.description = body.get(
                "description", resource.description
            )
            resource.save()

            return JsonResponse({"message": "Resource updated"})

        except (ValueError, TypeError, json.JSONDecodeError):
            return JsonResponse(
                {"error": "Invalid resource data."},
                status=400,
            )

    if request.method == "DELETE":
        resource.delete()
        return JsonResponse({"message": "Resource deleted"})

    return JsonResponse(
        {"error": "Method not allowed"},
        status=405,
    )
@csrf_exempt
def resource_list(request):
    if request.method == "GET":
        resources = Resource.objects.all()

        data = [
            {
                "id": resource.id,
                "name": resource.name,
                "category": resource.category,
                "total_quantity": resource.total_quantity,
                "available_quantity": resource.available_quantity,
                "availability": resource.availability,
                "description": resource.description,
            }
            for resource in resources
        ]

        return JsonResponse(data, safe=False)

    if request.method == "POST":
        try:
            data = json.loads(request.body)

            resource = Resource.objects.create(
                name=data["name"].strip(),
                category=data.get("category", ""),
                total_quantity=int(data.get("total_quantity", 1)),
                available_quantity=int(data.get("available_quantity", 1)),
                availability=data.get("availability", "Available"),
                description=data.get("description", ""),
            )

            return JsonResponse(
                {
                    "message": "Resource created successfully",
                    "id": resource.id,
                },
                status=201,
            )

        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            return JsonResponse(
                {"error": "Invalid resource data"},
                status=400,
            )

    return JsonResponse(
        {"error": "Method not allowed"},
        status=405,
    )


@csrf_exempt
@require_http_methods(["GET","PUT", "DELETE"])
def attendee_detail(request, attendee_id):
    print("ATTENDEE DETAIL VIEW CALLED:", request.method, attendee_id)

    if request.method not in ["GET","PUT", "DELETE"]:
        return JsonResponse(
        {"error": "Method not allowed."},
        status=405
    )

    try:
        attendee = Attendee.objects.get(pk=attendee_id)
    except Attendee.DoesNotExist:
        return JsonResponse(
            {"error": "Attendee not found."},
            status=404
        )

    if request.method == "GET":
        ticket = getattr(attendee, "digital_ticket", None)
        attendance = getattr(attendee, "attendance_record", None)

        return JsonResponse({
            "id": attendee.id,
            "full_name": attendee.full_name,
            "email": attendee.email,
            "phone": attendee.phone,
            "event_id": attendee.event_id,
            "event_name": attendee.event.name,
            "category": attendee.category,
            "ticket_id": ticket.ticket_id if ticket else None,
            "ticket_status": ticket.status if ticket else "Not Generated",
            "attendance_status": "Present" if attendance else "Absent"
        })

    if request.method == "DELETE":
        attendee.delete()
        return JsonResponse({
            "message": "Attendee deleted successfully."
        })

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse(
            {"error": "Invalid JSON data."},
            status=400
        )

    full_name = str(data.get("full_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    phone = str(data.get("phone", "")).strip()
    category = str(data.get("category", "")).strip()
    event_id = data.get("event_id")

    if not all([full_name, email, phone, category]) or event_id is None:
        return JsonResponse(
            {"error": "All fields are required."},
            status=400
        )

    if len(full_name) > 100:
        return JsonResponse(
            {"error": "Name must be 100 characters or fewer."},
            status=400
        )

    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse(
            {"error": "Enter a valid email address."},
            status=400
        )

    if not re.fullmatch(r"\+?\d{7,15}", phone):
        return JsonResponse(
            {"error": "Enter a valid phone number."},
            status=400
        )

    if category not in dict(Attendee.CATEGORY_CHOICES):
        return JsonResponse(
            {"error": "Invalid attendee category."},
            status=400
        )

    try:
        event = Event.objects.get(pk=int(event_id))
    except (ValueError, TypeError, Event.DoesNotExist):
        return JsonResponse(
            {"error": "Select a valid event."},
            status=400
        )

    duplicate = Attendee.objects.filter(
        email__iexact=email,
        event=event
    ).exclude(pk=attendee.pk).exists()

    if duplicate:
        return JsonResponse(
            {"error": "This email is already registered for this event."},
            status=409
        )

    attendee.full_name = full_name
    attendee.email = email
    attendee.phone = phone
    attendee.event = event
    attendee.category = category

    try:
        with transaction.atomic():
            attendee.save()
    except IntegrityError:
        return JsonResponse(
            {"error": "This email is already registered for this event."},
            status=409
        )
        # Send registration confirmation email
    try:
        notification_sent = send_attendee_registration_email(attendee)
        print("Registration email notification:", notification_sent)

    except Exception as error:
        notification_sent = False
        print("Registration email error:", error)
    

    return JsonResponse({
        "message": "Attendee updated successfully."
    })

@csrf_exempt
@require_http_methods(["GET", "POST"])
def attendee_list(request):
    if request.method == "POST":
        return attendee_register(request)

    if request.method == "GET":
        attendees = Attendee.objects.select_related("event").all()

        data = [
            {
                "id": a.id,
                "full_name": a.full_name,
                "email": a.email,
                "phone": a.phone,
                "event_id": a.event_id,
                "event_name": a.event.name,
                "category": a.category,

                "ticket_id": (
                    a.digital_ticket.ticket_id
                    if hasattr(a, "digital_ticket") else None
                ),

                "ticket_status": (
                    a.digital_ticket.status
                    if hasattr(a, "digital_ticket") else "Not Generated"
                ),

                "attendance_status": (
                    "Present"
                    if hasattr(a, "attendance_record")
                    else (
                        "Cancelled"
                        if hasattr(a, "digital_ticket")
                        and a.digital_ticket.status == "Cancelled"
                        else "Absent"
                    )
                ),

                "check_in_time": (
                    a.attendance_record.check_in_time.strftime(
                        "%Y-%m-%d %H:%M:%S"
                    )
                    if hasattr(a, "attendance_record") else None
                )
            }
            for a in attendees
        ]

        return JsonResponse(data, safe=False)

    return JsonResponse(
        {"error": "Method not allowed."},
        status=405
    )


@csrf_exempt
@api_login_required
def attendee_register(request):

    if request.method != "POST":
        return JsonResponse(
            {"error": "Method not allowed."},
            status=405
        )

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse(
            {"error": "Invalid JSON data."},
            status=400
        )

    full_name = str(data.get("full_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    phone = str(data.get("phone", "")).strip()
    category = str(data.get("category", "")).strip()
    event_id = data.get("event_id")

    if not all([full_name, email, phone, category]) or event_id is None:
        return JsonResponse(
            {"error": "All fields are required."},
            status=400
        )

    if len(full_name) > 100:
        return JsonResponse(
            {"error": "Name must be 100 characters or fewer."},
            status=400
        )

    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse(
            {"error": "Enter a valid email address."},
            status=400
        )

    if not re.fullmatch(r"\+?\d{7,15}", phone):
        return JsonResponse(
            {"error": "Enter a valid phone number."},
            status=400
        )

    if category not in dict(Attendee.CATEGORY_CHOICES):
        return JsonResponse(
            {"error": "Invalid attendee category."},
            status=400
        )

    try:
        event = Event.objects.get(pk=int(event_id))
    except (ValueError, TypeError, Event.DoesNotExist):
        return JsonResponse(
            {"error": "Select a valid event."},
            status=400
        )

    if Attendee.objects.filter(
        email__iexact=email,
        event=event
    ).exists():
        return JsonResponse(
            {"error": "This email is already registered for this event."},
            status=409
        )

    try:
        with transaction.atomic():

            attendee = Attendee.objects.create(
                full_name=full_name,
                email=email,
                phone=phone,
                event=event,
                category=category,
            )

            # Automatically generate digital ticket
            ticket = DigitalTicket.objects.create(
                attendee=attendee
            )

    except IntegrityError:
        return JsonResponse(
            {"error": "This email is already registered for this event."},
            status=409
        )
        # Send registration confirmation email
    notification_sent = False

    try:
        notification_sent = send_attendee_registration_email(attendee)
        print("Registration email notification:", notification_sent)

    except Exception as error:
        print("Registration email error:", error)

    return JsonResponse(
        {
            "message": "Registration successful! Digital ticket generated.",
            "attendee_id": attendee.id,
            "ticket_id": ticket.ticket_id,
            "qr_code": request.build_absolute_uri(ticket.qr_code.url),
            "ticket_status": ticket.status,
             "notification_sent": notification_sent,

        },
        status=201
    )



@csrf_exempt
@require_http_methods(["POST"])
def verify_ticket(request):
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({
            "valid": False,
            "message": "Invalid JSON data."
        }, status=400)

    ticket_id = str(data.get("ticket_id", "")).strip()

    if not ticket_id:
        return JsonResponse({
            "valid": False,
            "message": "Ticket ID is required."
        }, status=400)

    try:
        with transaction.atomic():
            ticket = (
                DigitalTicket.objects
                .select_for_update()
                .select_related("attendee", "attendee__event")
                .get(ticket_id=ticket_id)
            )

            if ticket.status == "Used":
                return JsonResponse({
                    "valid": False,
                    "message": "Ticket Already Used.",
                    "ticket_id": ticket.ticket_id,
                    "status": ticket.status,
                }, status=409)

            if ticket.status == "Cancelled":
                return JsonResponse({
                    "valid": False,
                    "message": "Ticket Cancelled.",
                    "ticket_id": ticket.ticket_id,
                    "status": ticket.status,
                }, status=400)

            attendee = ticket.attendee
            attendance, created = AttendanceRecord.objects.get_or_create(
               attendee=attendee
                  )

            ticket.status = "Used"
            ticket.save(update_fields=["status"])

            return JsonResponse({
                "valid": True,
                "message": "Ticket verified successfully. Entry allowed!",
                "ticket_id": ticket.ticket_id,
                "attendee_name": attendee.full_name,
                "attendee_email": attendee.email,
                "attendee_phone": attendee.phone,
                "attendee_category": attendee.category,
                "event_name": attendee.event.name,
                "status": ticket.status,
            })

    except DigitalTicket.DoesNotExist:
        return JsonResponse({
            "valid": False,
            "message": "Invalid ticket. Ticket not found."
        }, status=404)

    
@csrf_exempt
@require_http_methods(["POST"])
def attendance_check_in(request):
    try:
        data = json.loads(request.body)
        ticket_id = str(data.get("ticket_id", "")).strip()

        if not ticket_id:
            return JsonResponse({
                "success": False,
                "message": "Please enter a Ticket ID."
            }, status=400)

        with transaction.atomic():
            ticket = (
                DigitalTicket.objects
                .select_for_update()
                .select_related("attendee", "attendee__event")
                .get(ticket_id=ticket_id)
            )

            if ticket.status == "Cancelled":
                return JsonResponse({
                    "success": False,
                    "message": "This ticket has been cancelled."
                }, status=400)

            if ticket.status == "Used":
                return JsonResponse({
                    "success": False,
                    "message": "This attendee has already checked in."
                }, status=409)

            attendance = AttendanceRecord.objects.filter(
                attendee=ticket.attendee
            ).first()

            if attendance:
                return JsonResponse({
                    "success": False,
                    "message": "Attendance has already been recorded."
                }, status=409)

            attendance = AttendanceRecord.objects.create(
                attendee=ticket.attendee
            )

            ticket.status = "Used"
            ticket.save(update_fields=["status"])

            return JsonResponse({
                "success": True,
                "message": "Check-in successful!",
                "ticket_id": ticket.ticket_id,
                "attendee_name": ticket.attendee.full_name,
                "event_name": ticket.attendee.event.name,
                "check_in_time": attendance.check_in_time.strftime(
                    "%Y-%m-%d %H:%M:%S"
                )
            })

    except DigitalTicket.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Invalid Ticket ID."
        }, status=404)

    except json.JSONDecodeError:
        return JsonResponse({
            "success": False,
            "message": "Invalid request data."
        }, status=400)
    
@require_http_methods(["GET"])

def attendance_report(request):
    events = Event.objects.all().order_by("id")

    report = []

    for event in events:
        attendees = Attendee.objects.filter(event=event)

        total_registered = attendees.count()

        cancelled = attendees.filter(
            digital_ticket__status="Cancelled"
        ).count()

        checked_in = AttendanceRecord.objects.filter(
            attendee__event=event
        ).count()

        active_registered = total_registered - cancelled

        absent = max(0, active_registered - checked_in)

        attendance_percentage = (
            round((checked_in / active_registered) * 100, 2)
            if active_registered > 0 else 0
        )

        report.append({
            "event_id": event.id,
            "event_name": event.name,
            "total_registered": total_registered,
            "checked_in": checked_in,
            "absent": absent,
            "cancelled": cancelled,
            "attendance_percentage": attendance_percentage
        })

    return JsonResponse({
        "success": True,
        "reports": report
    })
@require_http_methods(["GET", "POST"])
def vendor_list(request):

    if request.method == "GET":
        vendors = Vendor.objects.all().order_by('-created_at')

        data = []

        for vendor in vendors:
            data.append({
                "id": vendor.id,
                "company_name": vendor.company_name,
                "contact_person": vendor.contact_person,
                "email": vendor.email,
                "phone": vendor.phone,
                "service_type": vendor.service_type,
                "address": vendor.address,
                "approval_status": vendor.approval_status,
                "contract_status": vendor.contract_status,
                "created_at": vendor.created_at.strftime("%Y-%m-%d %H:%M")
            })

        return JsonResponse(data, safe=False)

    try:
        company_name = request.POST.get("company_name", "").strip()
        contact_person = request.POST.get("contact_person", "").strip()
        email = request.POST.get("email", "").strip()
        phone = request.POST.get("phone", "").strip()
        service_type = request.POST.get("service_type", "").strip()
        address = request.POST.get("address", "").strip()

        if not all([company_name, contact_person, email, phone, service_type]):
            return JsonResponse({
                "success": False,
                "message": "Please fill all required fields."
            }, status=400)

        if service_type not in dict(Vendor.SERVICE_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid service type."
            }, status=400)

        if Vendor.objects.filter(email__iexact=email).exists():
            return JsonResponse({
                "success": False,
                "message": "Vendor with this email already exists."
            }, status=400)

        vendor = Vendor.objects.create(
            company_name=company_name,
            contact_person=contact_person,
            email=email,
            phone=phone,
            service_type=service_type,
            address=address
        )

        return JsonResponse({
            "success": True,
            "message": "Vendor registered successfully!",
            "vendor_id": vendor.id
        }, status=201)

    except Exception as e:
        return JsonResponse({
            "success": False,
            "message": str(e)
        }, status=400)
@csrf_exempt
@require_http_methods(["GET", "POST"])
def vendor_assignment_list(request):

    # GET: List existing assignments
    if request.method == "GET":
        assignments = VendorAssignment.objects.select_related(
            "event", "vendor"
        ).all().order_by("-assigned_at")

        data = []

        for assignment in assignments:
            data.append({
                "id": assignment.id,
                "event_id": assignment.event_id,
                "event_name": assignment.event.name,
                "event_date": assignment.event.date.isoformat(),
                "vendor_id": assignment.vendor_id,
                "company_name": assignment.vendor.company_name,
                "service_type": assignment.vendor.service_type,
                "assignment_cost": float(assignment.assignment_cost),
                "status": assignment.status,
                "assigned_at": assignment.assigned_at.strftime(
                    "%Y-%m-%d %H:%M"
                ),
            })

        return JsonResponse(data, safe=False)

    # POST: Assign vendor to event
    try:
        data = json.loads(request.body)

        event_id = int(data.get("event_id"))
        vendor_id = int(data.get("vendor_id"))
        assignment_cost = Decimal(
            str(data.get("assignment_cost", 0))
        )
        status = data.get("status", "Pending")

        if not assignment_cost.is_finite() or assignment_cost < 0:
            return JsonResponse({
                "success": False,
                "message": "Assignment cost cannot be negative or invalid."
            }, status=400)

        if status not in dict(VendorAssignment.STATUS_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid assignment status."
            }, status=400)

        with transaction.atomic():

            event = Event.objects.select_for_update().get(
                id=event_id
            )

            vendor = Vendor.objects.select_for_update().get(
                id=vendor_id
            )

            # Only approved vendors with active contracts can be assigned
            if vendor.approval_status != "Approved":
                return JsonResponse({
                    "success": False,
                    "message": "Only approved vendors can be assigned."
                }, status=400)

            if vendor.contract_status != "Active":
                return JsonResponse({
                    "success": False,
                    "message": "Vendor must have an active contract."
                }, status=400)

            if event.status in ["Cancelled", "Completed"]:
                return JsonResponse({
                    "success": False,
                    "message": "Cannot assign vendors to cancelled or completed events."
                }, status=400)

            # Prevent duplicate assignments
            if VendorAssignment.objects.filter(
                event=event,
                vendor=vendor
            ).exists():
                return JsonResponse({
                    "success": False,
                    "message": "This vendor is already assigned to this event."
                }, status=409)

            # Prevent overlapping assignments for the same vendor
            if event.start_time and event.end_time:

                conflicting = VendorAssignment.objects.filter(
                    vendor=vendor,
                    event__date=event.date,
                    event__start_time__lt=event.end_time,
                    event__end_time__gt=event.start_time,
                ).exclude(
                    status="Cancelled"
                ).exclude(
                    event__status__in=["Cancelled", "Completed"]
                ).exists()

                if conflicting:
                    return JsonResponse({
                        "success": False,
                        "message": "This vendor is already assigned to another event during this time."
                    }, status=409)

            

            from django.db.models import Sum

            total_cost = VendorAssignment.objects.filter(
                event=event
            ).exclude(
                status="Cancelled"
            ).aggregate(
                total=Sum("assignment_cost")
            )["total"] or Decimal("0")

            if total_cost + assignment_cost > event.budget:
                return JsonResponse({
                    "success": False,
                    "message": (
                        f"Assignment exceeds event budget. "
                        f"Available budget: {event.budget - total_cost}"
                    )
                }, status=400)

            assignment = VendorAssignment.objects.create(
                event=event,
                vendor=vendor,
                assignment_cost=assignment_cost,
                status=status
            )

        return JsonResponse({
            "success": True,
            "message": "Vendor assigned to event successfully!",
            "assignment_id": assignment.id
        }, status=201)

    except (ValueError, TypeError, InvalidOperation, json.JSONDecodeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid assignment data."
        }, status=400)

    except (Event.DoesNotExist, Vendor.DoesNotExist):
        return JsonResponse({
            "success": False,
            "message": "Selected event or vendor does not exist."
        }, status=404)

    except IntegrityError:
        return JsonResponse({
            "success": False,
            "message": "This vendor is already assigned to this event."
        }, status=409)


@csrf_exempt
@require_http_methods(["PUT", "DELETE"])
def vendor_assignment_detail(request, assignment_id):

    try:
        assignment = VendorAssignment.objects.select_related(
            "event", "vendor"
        ).get(id=assignment_id)

    except VendorAssignment.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Vendor assignment not found."
        }, status=404)

    # DELETE assignment
    if request.method == "DELETE":
        assignment.delete()

        return JsonResponse({
            "success": True,
            "message": "Vendor assignment deleted successfully."
        })

    # UPDATE assignment
    try:
        data = json.loads(request.body)

        new_cost = Decimal(
            str(data.get("assignment_cost", assignment.assignment_cost))
        )

        new_status = data.get("status", assignment.status)

        if not new_cost.is_finite() or new_cost < 0:
            return JsonResponse({
                "success": False,
                "message": "Assignment cost must be zero or greater."
            }, status=400)

        if new_status not in dict(VendorAssignment.STATUS_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid assignment status."
            }, status=400)

        if new_status != "Cancelled":

            event = assignment.event

            if event.status in ["Cancelled", "Completed"]:
                return JsonResponse({
                    "success": False,
                    "message": "Cannot activate an assignment for a cancelled or completed event."
                }, status=400)

            from django.db.models import Sum

            other_cost = VendorAssignment.objects.filter(
                event=event
            ).exclude(
                id=assignment.id
            ).exclude(
                status="Cancelled"
            ).aggregate(
                total=Sum("assignment_cost")
            )["total"] or Decimal("0")

            if other_cost + new_cost > event.budget:
                return JsonResponse({
                    "success": False,
                    "message": "Updated assignment exceeds the event budget."
                }, status=400)

            if event.start_time and event.end_time:
                conflict = VendorAssignment.objects.filter(
                    vendor=assignment.vendor,
                    event__date=event.date,
                    event__start_time__lt=event.end_time,
                    event__end_time__gt=event.start_time,
                ).exclude(
                    id=assignment.id
                ).exclude(
                    status="Cancelled"
                ).exclude(
                    event__status__in=["Cancelled", "Completed"]
                ).exists()

                if conflict:
                    return JsonResponse({
                        "success": False,
                        "message": "Vendor has a conflicting event assignment."
                    }, status=409)

        assignment.assignment_cost = new_cost
        assignment.status = new_status
        assignment.save(update_fields=[
            "assignment_cost",
            "status"
        ])

        return JsonResponse({
            "success": True,
            "message": "Vendor assignment updated successfully."
        })

    except (ValueError, TypeError, InvalidOperation, json.JSONDecodeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid assignment data."
        }, status=400)
    
@csrf_exempt
@require_http_methods(["GET", "POST"])


def expense_list(request):
    if request.method == "GET":

        expenses = Expense.objects.select_related("event").all().order_by("-expense_date")

        event_id = request.GET.get("event_id")

        if event_id:
            expenses = expenses.filter(event_id=event_id)

        data = []

        for expense in expenses:
            data.append({
                "id": expense.id,
                "event_id": expense.event_id,
                "event_name": expense.event.name,
                "category": expense.category,
                "description": expense.description,
                "amount": float(expense.amount),
                "expense_date": expense.expense_date.isoformat(),
                "approval_status": expense.approval_status,
            })

        return JsonResponse(data, safe=False)

    # POST: Add a new expense
    try:
        data = json.loads(request.body)

        event_id = data.get("event_id")
        category = str(data.get("category", "")).strip()
        description = str(data.get("description", "")).strip()

        if not all([event_id, category, description]):
            return JsonResponse({
                "success": False,
                "message": "All fields are required."
            }, status=400)

        if category not in dict(Expense.CATEGORY_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid expense category."
            }, status=400)

        event = Event.objects.get(id=int(event_id))

        amount = Decimal(str(data.get("amount")))

        if not amount.is_finite() or amount < 0:
            return JsonResponse({
                "success": False,
                "message": "Expense amount must be zero or greater."
            }, status=400)

        expense_date = date.fromisoformat(data.get("expense_date", ""))

        expense = Expense.objects.create(
            event=event,
            category=category,
            description=description,
            amount=amount,
            expense_date=expense_date
        )

        return JsonResponse({
            "success": True,
            "message": "Expense added successfully.",
            "expense_id": expense.id
        }, status=201)

    except Event.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Selected event does not exist."
        }, status=404)

    except (ValueError, TypeError, InvalidOperation,
            KeyError, json.JSONDecodeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid expense data."
        }, status=400)
    
@csrf_exempt
@require_http_methods(["PUT", "DELETE"])
def expense_detail(request, expense_id):

    try:
        expense = Expense.objects.get(id=expense_id)

    except Expense.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Expense not found."
        }, status=404)

    # DELETE: Remove expense
    if request.method == "DELETE":
        expense.delete()

        return JsonResponse({
            "success": True,
            "message": "Expense deleted successfully."
        })

    # PUT: Update expense
    try:
        data = json.loads(request.body)

        category = str(
            data.get("category", expense.category)
        ).strip()

        description = str(
            data.get("description", expense.description)
        ).strip()

        amount = Decimal(str(
            data.get("amount", expense.amount)
        ))

        expense_date = date.fromisoformat(
            data.get(
                "expense_date",
                expense.expense_date.isoformat()
            )
        )

        if category not in dict(Expense.CATEGORY_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid expense category."
            }, status=400)

        if not description:
            return JsonResponse({
                "success": False,
                "message": "Description is required."
            }, status=400)

        if not amount.is_finite() or amount < 0:
            return JsonResponse({
                "success": False,
                "message": "Invalid expense amount."
            }, status=400)

        expense.category = category
        expense.description = description
        expense.amount = amount
        expense.expense_date = expense_date

        expense.save()

        return JsonResponse({
            "success": True,
            "message": "Expense updated successfully."
        })

    except (ValueError, TypeError, InvalidOperation,
            json.JSONDecodeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid expense data."
        }, status=400)
    
@require_http_methods(["GET"])
def budget_summary(request, event_id):

    try:
        event = Event.objects.get(id=event_id)

    except Event.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Event not found."
        }, status=404)

    total_expenses = Expense.objects.filter(
        event=event
    ).aggregate(
        total=Sum("amount")
    )["total"] or Decimal("0")

    total_budget = event.budget

    remaining_budget = total_budget - total_expenses

    if total_budget > 0:
        utilization = round(
            float(total_expenses / total_budget * 100), 2
        )
    else:
        utilization = 0

    return JsonResponse({
        "success": True,
        "event_id": event.id,
        "event_name": event.name,
        "total_budget": float(total_budget),
        "total_expenses": float(total_expenses),
        "remaining_budget": float(remaining_budget),
        "budget_utilization": utilization
    })

@csrf_exempt
@require_http_methods(["GET", "POST"])
def sponsorship_list(request):

    # GET: Retrieve all sponsorships
    if request.method == "GET":

        sponsorships = Sponsorship.objects.select_related(
            "event"
        ).all().order_by("-created_at")

        event_id = request.GET.get("event_id")

        if event_id:
            sponsorships = sponsorships.filter(event_id=event_id)

        data = []

        for sponsor in sponsorships:
            data.append({
                "id": sponsor.id,
                "event_id": sponsor.event_id,
                "event_name": sponsor.event.name,
                "sponsor_name": sponsor.sponsor_name,
                "contact_person": sponsor.contact_person,
                "email": sponsor.email,
                "phone": sponsor.phone,
                "amount": float(sponsor.amount),
                "category": sponsor.category,
                "payment_status": sponsor.payment_status,
                "created_at": sponsor.created_at.strftime(
                    "%Y-%m-%d %H:%M"
                )
            })

        return JsonResponse(data, safe=False)

    # POST: Register a new sponsor
    try:
        data = json.loads(request.body)

        sponsor_name = str(
            data.get("sponsor_name", "")
        ).strip()

        contact_person = str(
            data.get("contact_person", "")
        ).strip()

        email = str(data.get("email", "")).strip()

        phone = str(data.get("phone", "")).strip()

        category = str(data.get("category", "")).strip()

        event_id = data.get("event_id")

        if not all([sponsor_name, phone, category, event_id]):
            return JsonResponse({
                "success": False,
                "message": "Sponsor name, phone, category and event are required."
            }, status=400)

        if category not in dict(Sponsorship.CATEGORY_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid sponsorship category."
            }, status=400)

        amount = Decimal(str(data.get("amount")))

        if not amount.is_finite() or amount <= 0:
            return JsonResponse({
                "success": False,
                "message": "Sponsorship amount must be greater than zero."
            }, status=400)

        if email:
            validate_email(email)

        if len(phone) > 20:
            return JsonResponse({
                "success": False,
                "message": "Phone number is too long."
            }, status=400)

        payment_status = data.get("payment_status", "Pending")

        if payment_status not in dict(Sponsorship.PAYMENT_CHOICES):
            return JsonResponse({
                "success": False,
                "message": "Invalid payment status."
            }, status=400)

        event = Event.objects.get(id=int(event_id))

        sponsor = Sponsorship.objects.create(
            event=event,
            sponsor_name=sponsor_name,
            contact_person=contact_person,
            email=email,
            phone=phone,
            amount=amount,
            category=category,
            payment_status=payment_status
        )

        return JsonResponse({
            "success": True,
            "message": "Sponsor registered successfully.",
            "sponsorship_id": sponsor.id
        }, status=201)

    except Event.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Selected event does not exist."
        }, status=404)

    except (ValueError, TypeError, InvalidOperation,
            KeyError, json.JSONDecodeError, ValidationError):
        return JsonResponse({
            "success": False,
            "message": "Invalid sponsorship data."
        }, status=400)
    
@require_http_methods(["GET"])
def sponsorship_revenue(request):

    sponsorships = Sponsorship.objects.all()

    event_id = request.GET.get("event_id")

    if event_id:
        try:
            event = Event.objects.get(id=int(event_id))
            sponsorships = sponsorships.filter(event=event)

        except (ValueError, TypeError, Event.DoesNotExist):
            return JsonResponse({
                "success": False,
                "message": "Selected event does not exist."
            }, status=404)

    total_received = sponsorships.filter(
        payment_status="Received"
    ).aggregate(
        total=Sum("amount")
    )["total"] or Decimal("0")

    total_pending = sponsorships.filter(
        payment_status="Pending"
    ).aggregate(
        total=Sum("amount")
    )["total"] or Decimal("0")

    return JsonResponse({
        "success": True,
        "total_sponsorship_revenue": float(total_received),
        "total_pending_sponsorship": float(total_pending)
    })

@csrf_exempt
@require_http_methods(["PUT"])
def expense_approval(request, expense_id):

    try:
        expense = Expense.objects.get(id=expense_id)

    except Expense.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Expense not found."
        }, status=404)

    try:
        data = json.loads(request.body)

        status = str(data.get("approval_status", "")).strip()

        if status not in ["Approved", "Rejected"]:
            return JsonResponse({
                "success": False,
                "message": "Status must be Approved or Rejected."
            }, status=400)

        expense.approval_status = status

        expense.save(update_fields=["approval_status", "updated_at"])

        notification_sent = False
        try:
            notification_sent = send_expense_approval_email(expense)
            print("Expense approval email notification:", notification_sent)
        except Exception as error:
            print("Expense approval email error:", error)

        return JsonResponse({
            "success": True,
            "message": f"Expense {status.lower()} successfully.",
            "expense_id": expense.id,
            "approval_status": expense.approval_status,
            "notification_sent": notification_sent
        })

    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({
            "success": False,
            "message": "Invalid JSON data."
        }, status=400)
    

@require_http_methods(["GET"])
def operational_forecast(request):
    upcoming_events = Event.objects.filter(
        date__gte=date.today()
    ).exclude(status="Cancelled").order_by("date")

    forecasts = []

    for event in upcoming_events:
        expected = event.expected_attendees

        suitable_venues = Venue.objects.filter(
            capacity__gte=expected
        ).order_by("capacity")

        equipment_requirements = []

        for resource in Resource.objects.all():
            name = resource.name.lower()

            if "chair" in name:
                required = expected
            elif "table" in name:
                required = (expected + 3) // 4
            elif "projector" in name or "light" in name:
                required = 1
            else:
                required = 0

            total = resource.total_quantity
            available = resource.available_quantity

            valid = (
                total > 0 and
                0 <= available <= total
            )

            if resource.availability.lower() == "unavailable":
                usable = 0
            else:
                usable = available

            equipment_requirements.append({
                "resource_id": resource.id,
                "resource_name": resource.name,
                "required_quantity": required,
                "available_quantity": usable if valid else None,
                "sufficient": (
                    valid and usable >= required
                ),
                "valid_inventory": valid
            })


        forecasts.append({
            "event_id": event.id,
            "event_name": event.name,
            "event_date": str(event.date),
            "expected_attendees": expected,
            "predicted_attendance": expected,
            "equipment_requirements": equipment_requirements,
            "recommended_venues": [
                {
                    "venue_id": venue.id,
                    "venue_name": venue.name,
                    "capacity": venue.capacity
                }
                for venue in suitable_venues[:5]
            ],
            "historical_data_available": False,
            "message": (
                "Historical attendance data is not available yet. "
                "This forecast uses expected attendees."
            )
        })

    return JsonResponse({
        "success": True,
        "forecast_count": len(forecasts),
        "forecasts": forecasts
    })
# ==========================================
# DAY 5 - EVENT REMINDER API
# ==========================================

@csrf_exempt
@api_login_required
@require_http_methods(["POST"])
def send_event_reminders(request, event_id):

    try:
        event = Event.objects.get(id=event_id)

        if event.date < date.today():
            return JsonResponse({
                "success": False,
                "message": "Cannot send reminders for past events."
            }, status=400)

        attendees = Attendee.objects.filter(event=event)

        sent_count = 0
        failed_count = 0
        skipped_count = 0

        for attendee in attendees:

            already_sent = Notification.objects.filter(
                attendee=attendee,
                event=event,
                notification_type="Event Reminder",
                status="Sent"
            ).exists()

            if already_sent:
                skipped_count += 1
                continue

            try:
                if send_event_reminder_email(attendee):
                    sent_count += 1
                else:
                    failed_count += 1

            except Exception as error:
                print("Reminder error:", error)
                failed_count += 1

        return JsonResponse({
            "success": True,
            "event": event.name,
            "total_attendees": attendees.count(),
            "sent": sent_count,
            "failed": failed_count,
            "skipped": skipped_count,
            "message": "Event reminder process completed."
        })

    except Event.DoesNotExist:
        return JsonResponse({
            "success": False,
            "message": "Event not found."
        }, status=404)
    
# DAY 5 - NOTIFICATION HISTORY API

@api_login_required
@require_http_methods(["GET"])
def notification_list(request):

    notifications = Notification.objects.select_related(
        "event"
    ).order_by("-created_at")

    data = []

    for notification in notifications:
        data.append({
            "id": notification.id,
            "recipient_email": notification.recipient_email,
            "event_name": (
                notification.event.name
                if notification.event else "N/A"
            ),
            "notification_type": notification.notification_type,
            "status": notification.status,
            "sent_at": (
                notification.sent_at.isoformat()
                if notification.sent_at else None
            ),
            "created_at": notification.created_at.isoformat(),
        })

    return JsonResponse({
        "success": True,
        "total": notifications.count(),
        "sent": notifications.filter(status="Sent").count(),
        "pending": notifications.filter(status="Pending").count(),
        "failed": notifications.filter(status="Failed").count(),
        "notifications": data,
    })

