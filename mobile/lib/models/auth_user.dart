/// The authenticated user + their RBAC permissions, as returned by /api/auth/login and /api/auth/me.
class AuthPermission {
  final String module;
  final bool canView;
  final bool canCreate;
  final bool canEdit;
  final bool canDelete;
  final bool canExport;
  final bool canApprove;

  AuthPermission({
    required this.module,
    required this.canView,
    required this.canCreate,
    required this.canEdit,
    required this.canDelete,
    required this.canExport,
    required this.canApprove,
  });

  factory AuthPermission.fromJson(Map<String, dynamic> json) => AuthPermission(
        module: json['module'] as String? ?? '',
        canView: json['can_view'] as bool? ?? false,
        canCreate: json['can_create'] as bool? ?? false,
        canEdit: json['can_edit'] as bool? ?? false,
        canDelete: json['can_delete'] as bool? ?? false,
        canExport: json['can_export'] as bool? ?? false,
        canApprove: json['can_approve'] as bool? ?? false,
      );
}

class AuthUser {
  final String id;
  final String name;
  final String email;
  final String role;
  final String tenantId;
  final List<AuthPermission> permissions;

  AuthUser({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    required this.tenantId,
    required this.permissions,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) => AuthUser(
        id: json['id'] as String? ?? '',
        name: json['name'] as String? ?? '',
        email: json['email'] as String? ?? '',
        role: json['role'] as String? ?? '',
        tenantId: json['tenant_id'] as String? ?? '',
        permissions: (json['permissions'] as List<dynamic>? ?? [])
            .map((e) => AuthPermission.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  bool can(String module, {String action = 'can_view'}) {
    if (role == 'super_admin') return true;
    final p = permissions.where((x) => x.module == module).firstOrNull;
    if (p == null) return false;
    switch (action) {
      case 'can_create':
        return p.canCreate;
      case 'can_edit':
        return p.canEdit;
      case 'can_delete':
        return p.canDelete;
      case 'can_export':
        return p.canExport;
      case 'can_approve':
        return p.canApprove;
      default:
        return p.canView;
    }
  }
}

extension _FirstOrNull<E> on Iterable<E> {
  E? get firstOrNull {
    final it = iterator;
    return it.moveNext() ? it.current : null;
  }
}
