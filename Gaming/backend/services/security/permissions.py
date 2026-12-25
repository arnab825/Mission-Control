"""
Mission Control — Role & Capability Permissions
"""
from __future__ import annotations

from enum import Enum
from .authorization import AuthorizationError, VerifiedSession


class Permission(str, Enum):
    READ_PROFILE = "read_profile"
    WRITE_PROFILE = "write_profile"
    READ_LIBRARY = "read_library"
    WRITE_LIBRARY = "write_library"
    READ_PREFERENCES = "read_preferences"
    WRITE_PREFERENCES = "write_preferences"
    SWITCH_LINKED_IDENTITY = "switch_linked_identity"
    REQUEST_MEMORY_OPTIMIZATION = "request_memory_optimization"


def has_permission(session: VerifiedSession, permission: Permission) -> bool:
    """Check whether the verified session holds the requested permission."""
    if not session or not session.verified or session.is_expired():
        return False
    if session.is_guest:
        return permission in {
            Permission.READ_PROFILE,
            Permission.READ_LIBRARY,
            Permission.READ_PREFERENCES,
            Permission.REQUEST_MEMORY_OPTIMIZATION,
        }
    return True


def require_permission(session: VerifiedSession, permission: Permission) -> None:
    """Raise AuthorizationError if the session lacks the requested permission."""
    if not has_permission(session, permission):
        raise AuthorizationError(f"Permission denied: {permission.value}")
