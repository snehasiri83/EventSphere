

from django.db import models


class Venue(models.Model):
    name = models.CharField(max_length=100)
    location = models.CharField(max_length=150)
    capacity = models.PositiveIntegerField()
    cost_per_day = models.DecimalField(
        max_digits=10, decimal_places=2
    )
    availability = models.CharField(
        max_length=20, default="Available"
    )
    description = models.TextField(blank=True)

    def __str__(self):
        return self.name



class Event(models.Model):
    name = models.CharField(max_length=100)
    event_type = models.CharField(max_length=50)
    date = models.DateField()

    # New scheduling fields
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)

    expected_attendees = models.PositiveIntegerField(default=0)
    budget = models.DecimalField(
        max_digits=10, decimal_places=2, default=0
    )
    status = models.CharField(max_length=20, default="Planned")
    venue = models.ForeignKey(
        Venue,
        on_delete=models.PROTECT,
        related_name="events"
    )

    def __str__(self):
        return self.name

class Resource(models.Model):
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=50)
    total_quantity = models.PositiveIntegerField(default=1)
    available_quantity = models.PositiveIntegerField(default=1)
    availability = models.CharField(max_length=20, default="Available")
    description = models.TextField(blank=True)

    def __str__(self):
        return self.name
    
class ResourceAssignment(models.Model):
    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="resource_assignments"
    )
    resource = models.ForeignKey(
        Resource,
        on_delete=models.PROTECT,
        related_name="assignments"
    )
    quantity = models.PositiveIntegerField()

    def __str__(self):
        return (
            f"{self.event.name} - "
            f"{self.resource.name} ({self.quantity})"
        )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["event", "resource"],
                name="unique_event_resource_assignment"
            ),
            models.CheckConstraint(
                condition=models.Q(quantity__gt=0),
                name="resource_assignment_quantity_positive"
            ),
        ]
from django.db import models

# Add this class below your existing models.

class Attendee(models.Model):
    CATEGORY_CHOICES = [
        ("VIP", "VIP"),
        ("Guest", "Guest"),
        ("Speaker", "Speaker"),
        ("Sponsor", "Sponsor"),
        ("Volunteer", "Volunteer"),
    ]

    full_name = models.CharField(max_length=100)
    email = models.EmailField()
    phone = models.CharField(max_length=15)

    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="attendees"
    )

    category = models.CharField(
        max_length=20,
        choices=CATEGORY_CHOICES
    )

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["email", "event"],
                name="unique_attendee_per_event"
            )
        ]

    def __str__(self):
        return f"{self.full_name} - {self.event.name}"
    

class DigitalTicket(models.Model):
    STATUS_CHOICES = [
        ("Valid", "Valid"),
        ("Used", "Used"),
        ("Cancelled", "Cancelled"),
    ]

    ticket_id = models.CharField(
        max_length=20,
        unique=True,
        null=True,
        blank=True
    )

    attendee = models.OneToOneField(
        Attendee,
        on_delete=models.CASCADE,
        related_name="digital_ticket"
    )

    qr_code = models.ImageField(
        upload_to="tickets/qr_codes/",
        blank=True,
        null=True
    )

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="Valid"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        is_new = self.pk is None

        if is_new:
            super().save(*args, **kwargs)

        update_fields = []

        if not self.ticket_id:
            self.ticket_id = f"EVT{self.pk:04d}"
            update_fields.append("ticket_id")

        if not self.qr_code:
            import qrcode
            from io import BytesIO
            from django.core.files.base import ContentFile

            qr = qrcode.make(f"EventSphere|{self.ticket_id}")

            buffer = BytesIO()
            qr.save(buffer, format="PNG")

            self.qr_code.save(
                f"{self.ticket_id}.png",
                ContentFile(buffer.getvalue()),
                save=False
            )
            update_fields.append("qr_code")

        if update_fields:
            super().save(update_fields=update_fields)
        elif not is_new:
            super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.ticket_id} - {self.attendee.full_name}"

class AttendanceRecord(models.Model):

    attendee = models.OneToOneField(
        Attendee,
        on_delete=models.CASCADE,
        related_name="attendance_record"
    )

    check_in_time = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return (
            f"{self.attendee.full_name} - "
            f"{self.check_in_time}"
        )
class Vendor(models.Model):

    SERVICE_CHOICES = [
        ('Catering', 'Catering'),
        ('Decoration', 'Decoration'),
        ('Photography', 'Photography'),
        ('Sound System', 'Sound System'),
        ('Lighting', 'Lighting'),
        ('Other', 'Other'),
    ]

    APPROVAL_CHOICES = [
        ('Pending', 'Pending'),
        ('Approved', 'Approved'),
        ('Rejected', 'Rejected'),
    ]

    CONTRACT_CHOICES = [
        ('Pending', 'Pending'),
        ('Active', 'Active'),
        ('Expired', 'Expired'),
        ('Terminated', 'Terminated'),
    ]

    company_name = models.CharField(max_length=200)
    contact_person = models.CharField(max_length=150)
    email = models.EmailField()
    phone = models.CharField(max_length=20)

    service_type = models.CharField(
        max_length=50,
        choices=SERVICE_CHOICES
    )

    address = models.TextField(blank=True)

    business_document = models.FileField(
        upload_to='vendor_documents/',
        blank=True,
        null=True
    )

    approval_status = models.CharField(
        max_length=20,
        choices=APPROVAL_CHOICES,
        default='Pending'
    )

    contract_status = models.CharField(
        max_length=20,
        choices=CONTRACT_CHOICES,
        default='Pending'
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.company_name
class VendorAssignment(models.Model):

    STATUS_CHOICES = [
        ("Pending", "Pending"),
        ("Confirmed", "Confirmed"),
        ("Completed", "Completed"),
        ("Cancelled", "Cancelled"),
    ]

    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="vendor_assignments"
    )

    vendor = models.ForeignKey(
        Vendor,
        on_delete=models.PROTECT,
        related_name="event_assignments"
    )

    assignment_cost = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0
    )

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="Pending"
    )

    assigned_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.vendor.company_name} - {self.event.name}"

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["event", "vendor"],
                name="unique_event_vendor_assignment"
            ),
            models.CheckConstraint(
                condition=models.Q(assignment_cost__gte=0),
                name="vendor_assignment_cost_nonnegative"
            ),
        ]

class Expense(models.Model):

    CATEGORY_CHOICES = [
        ("Venue", "Venue"),
        ("Catering", "Catering"),
        ("Staffing", "Staffing"),
        ("Marketing", "Marketing"),
        ("Logistics", "Logistics"),
        ("Equipment", "Equipment"),
    ]

    APPROVAL_CHOICES = [
        ("Pending", "Pending"),
        ("Approved", "Approved"),
        ("Rejected", "Rejected"),
    ]


    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="expenses"
    )

    category = models.CharField(
        max_length=30,
        choices=CATEGORY_CHOICES
    )

    description = models.CharField(max_length=255)

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    expense_date = models.DateField()

    approval_status = models.CharField(
        max_length=20,
        choices=APPROVAL_CHOICES,
        default="Pending"
    )


    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.category} - {self.event.name} - {self.amount}"

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gte=0),
                name="expense_amount_nonnegative"
            )
        ]

class Sponsorship(models.Model):

    CATEGORY_CHOICES = [
        ("Title", "Title Sponsor"),
        ("Platinum", "Platinum Sponsor"),
        ("Gold", "Gold Sponsor"),
        ("Silver", "Silver Sponsor"),
        ("Bronze", "Bronze Sponsor"),
        ("Other", "Other"),
    ]

    PAYMENT_CHOICES = [
        ("Pending", "Pending"),
        ("Received", "Received"),
    ]

    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="sponsorships"
    )

    sponsor_name = models.CharField(max_length=150)

    contact_person = models.CharField(
        max_length=100,
        blank=True
    )

    email = models.EmailField(blank=True)

    phone = models.CharField(max_length=20)

    amount = models.DecimalField(
        max_digits=10,
        decimal_places=2
    )

    category = models.CharField(
        max_length=20,
        choices=CATEGORY_CHOICES
    )

    payment_status = models.CharField(
        max_length=20,
        choices=PAYMENT_CHOICES,
        default="Pending"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.sponsor_name} - {self.event.name}"

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0),
                name="sponsorship_amount_positive"
            )
        ]
        # ==========================================
# DAY 5 - NOTIFICATION TRACKING
# ==========================================

class Notification(models.Model):

    NOTIFICATION_TYPES = [
        ("Registration", "Registration"),
        ("Event Reminder", "Event Reminder"),
        ("Expense Approved", "Expense Approved"),
        ("Expense Rejected", "Expense Rejected"),
    ]

    STATUS_CHOICES = [
        ("Pending", "Pending"),
        ("Sent", "Sent"),
        ("Failed", "Failed"),
    ]

    attendee = models.ForeignKey(
        Attendee,
        on_delete=models.CASCADE,
        null=True,
        blank=True
    )

    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        null=True,
        blank=True
    )

    recipient_email = models.EmailField()

    notification_type = models.CharField(
        max_length=30,
        choices=NOTIFICATION_TYPES
    )

    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default="Pending"
    )

    error_message = models.TextField(
        blank=True,
        null=True
    )

    sent_at = models.DateTimeField(
        null=True,
        blank=True
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.notification_type} - {self.recipient_email}"



