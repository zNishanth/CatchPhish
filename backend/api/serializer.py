from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers
from django.contrib.auth import get_user_model
from .models import ReportedURL

User = get_user_model()


class URLSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2048)


class ChainReportSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2048)


class LinkItemSerializer(serializers.Serializer):
    url = serializers.CharField(max_length=2048)          # CharField: mailto:/javascript: are reported "unknown", not 400
    text = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class SenderSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, allow_blank=True, required=False, default="")
    email = serializers.CharField(max_length=320)


class ScanSerializer(serializers.Serializer):
    links = LinkItemSerializer(many=True, allow_empty=True, max_length=60, required=False, default=list)
    sender = SenderSerializer(required=False, allow_null=True, default=None)
    page_url = serializers.CharField(max_length=2048, required=False, allow_blank=True, default="")
    context = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")


class SignupSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True)

    def validate_password(self, value):
        validate_password(value)   # the settings define validators, but nothing ever ran them
        return value

    class Meta:
        model = User
        fields = ["email", "username", "name", "password"]

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)


class ReportedURLSSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReportedURL
        fields = ["id", "url", "reported_date", "confirmed", "chain_tx_hash"]
