"""
Mission Control — Resource Ownership Enforcement
Ensures every user-owned record can only be accessed or mutated by its owner.
"""
from __future__ import annotations

from .authorization import AuthorizationError, VerifiedSession


def assert_owner(session: VerifiedSession, owner_user_id: str, resource_name: str = "resource") -> None:
    """Verify the authenticated session owns the target resource."""
    if not session or not session.verified or not session.user_id:
        raise AuthorizationError("Authentication required")
    if session.is_expired():
        raise AuthorizationError("Session has expired")
    if not owner_user_id or str(owner_user_id).strip() != session.user_id:
        raise AuthorizationError(f"Forbidden: cannot access another user's {resource_name}")


def assert_same_user_or_raise(
    active_user_id: str,
    target_user_id: str,
    resource_name: str = "account",
) -> None:
    """Strict user identity equality guard when only user IDs are compared."""
    if not active_user_id:
        raise AuthorizationError("Authentication required")
    if not target_user_id or str(target_user_id).strip() != str(active_user_id).strip():
        raise AuthorizationError(f"Forbidden: cross-user access to {resource_name} denied")
