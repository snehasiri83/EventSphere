from django.contrib import admin
from .models import Venue, Event, Resource, Notification


admin.site.register(Venue)
admin.site.register(Event)
admin.site.register(Resource)
admin.site.register(Notification)

