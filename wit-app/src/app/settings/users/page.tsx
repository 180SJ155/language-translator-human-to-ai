"use client";

import React, {useState, useEffect} from "react";
import {
  Users,
  UserCheck,
  UserPlus,
  UserX,
  Search,
  Edit,
  Ban,
  CheckCircle,
  XCircle,
  X,
  RefreshCw,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import {format} from "date-fns";

function UserFormModal({
  isOpen,
  onClose,
  user,
  roles,
  projects,
  onSubmit,
}: any) {
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [roleId, setRoleId] = useState("");
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      setEmail(user.email || "");
      setUsername(user.username || "");
      setRoleId(user.roleId || "");
      setProjectIds(user.projects?.map((p: any) => p.id) || []);
    } else {
      setEmail("");
      setUsername("");
      setRoleId("");
      setProjectIds([]);
    }
  }, [user, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    await onSubmit({email, username, roleId, projectIds}, user?.id);
    setLoading(false);
  };

  const toggleProject = (projectId: string) => {
    if (projectIds.includes(projectId)) {
      setProjectIds(projectIds.filter((id) => id !== projectId));
    } else {
      setProjectIds([...projectIds, projectId]);
    }
  };

  const selectedRole = roles.find((r: any) => r.id === roleId);
  const isSuperAdmin = selectedRole?.name === "超级管理员";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] transition-all duration-300">
      <div className="w-full max-w-[520px] rounded-2xl bg-white shadow-[0_20px_60px_rgba(0,0,0,0.2)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-800 tracking-tight">
            <UserPlus className="h-[18px] w-[18px] text-blue-600" />
            {user ? "编辑用户信息" : "邀请新用户"}
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="px-6 py-6">
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                邮箱地址 <span className="text-rose-500">*</span>
              </label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={!!user}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none transition-colors focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(37,99,235,0.1)] disabled:bg-slate-50 disabled:text-slate-400"
                placeholder="请输入用户邮箱，例如: zhangsan@company.com"
              />
              {!user && (
                <p className="text-xs text-slate-400 mt-1.5">
                  邀请邮件将发送到此地址，用户点击链接后完成注册
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                  用户名 <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none transition-colors focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(37,99,235,0.1)]"
                  placeholder="设置用户名"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                  角色 <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none transition-colors focus:border-blue-500 focus:shadow-[0_0_0_3px_rgba(37,99,235,0.1)] bg-white"
                >
                  <option value="">请选择角色</option>
                  {roles.map((r: any) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!isSuperAdmin && (
              <div>
                <label className="mb-2 block text-[13px] font-medium text-slate-700">
                  关联项目
                </label>
                <div className="grid grid-cols-2 gap-2 max-h-[160px] overflow-y-auto pr-1">
                  {projects.map((p: any) => {
                    const isChecked = projectIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${isChecked ? "border-blue-500 bg-blue-50/50" : "border-slate-200 bg-white hover:border-blue-300"}`}
                      >
                        <div className="flex h-5 items-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleProject(p.id)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                          />
                        </div>
                        <div className="text-[13px] font-medium text-slate-700 select-none truncate">
                          {p.name}
                        </div>
                      </label>
                    );
                  })}
                </div>
                {projects.length === 0 && (
                  <p className="text-[13px] text-slate-500">暂无项目可分配</p>
                )}
                <p className="text-xs text-slate-400 mt-1.5">
                  用户加入后可访问选中的项目空间
                </p>
              </div>
            )}

            {isSuperAdmin && (
              <div className="rounded-lg bg-emerald-50/80 border border-emerald-100 p-3 mt-2">
                <p className="text-[13px] text-emerald-700 font-medium flex items-center gap-1.5 mb-1">
                  <UserCheck className="h-4 w-4" />
                  超级管理员
                </p>
                <p className="text-[12px] text-emerald-600/90 leading-relaxed">
                  该角色默认拥有系统的所有最高权限及全部项目访问权，无需单独分配项目。
                </p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="mt-6 flex justify-end gap-2.5 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700 active:bg-blue-800 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {loading ? (
                "保存中..."
              ) : (
                <>
                  {!user && <UserPlus className="h-[14px] w-[14px]" />}
                  {user ? "确认修改" : "发送邀请"}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ConfirmModal({isOpen, onClose, title, message, type, onConfirm}: any) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40">
      <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <h3 className="mb-2 text-base font-semibold">{title}</h3>
        <p className="mb-5 text-[13px] text-slate-500">{message}</p>
        <div className="flex gap-3">
          <button
            className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className={`flex-1 rounded-lg px-4 py-2 text-[13px] font-medium text-white ${type === "danger" ? "bg-red-500 hover:bg-red-600" : "bg-amber-500 hover:bg-amber-600"}`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
}

export default function UserManagementPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    type: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    type: "warning",
    onConfirm: () => {},
  });

  const fetchUsers = async () => {
    try {
      const res = await fetch(
        `/api/users?search=${encodeURIComponent(search)}`,
      );
      const data = await res.json();
      if (data.data) setUsers(data.data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchDependencies = async () => {
    try {
      const [rolesRes, projectsRes] = await Promise.all([
        fetch("/api/roles"),
        fetch("/api/projects"),
      ]);
      const rolesData = await rolesRes.json();
      const projectsData = await projectsRes.json();
      if (rolesData.data) setRoles(rolesData.data);
      if (Array.isArray(projectsData)) setProjects(projectsData);
    } catch (e) {
      console.error(e);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    await Promise.all([fetchUsers(), fetchDependencies()]);
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, [search]);

  const activeUsers = users.filter((u) => u.status === "active").length;
  const pendingUsers = users.filter((u) => u.status === "pending").length;
  const disabledUsers = users.filter((u) => u.status === "disabled").length;

  const handleOpenInvite = () => {
    setEditingUser(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (user: any) => {
    setEditingUser(user);
    setIsModalOpen(true);
  };

  const handleSubmitModal = async (formData: any, userId?: string) => {
    try {
      const method = userId ? "PUT" : "POST";
      const payload = userId ? {...formData, id: userId} : formData;
      const res = await fetch("/api/users", {
        method,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setIsModalOpen(false);
        fetchUsers(); // 刷新列表
      } else {
        const err = await res.json();
        alert(err.error || "操作失败");
      }
    } catch (e) {
      console.error(e);
      alert("网络错误");
    }
  };

  const executeUpdateStatus = async (userId: string, newStatus: string) => {
    try {
      const res = await fetch("/api/users", {
        method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({id: userId, status: newStatus}),
      });
      if (res.ok) {
        fetchUsers();
      } else {
        const err = await res.json();
        alert(err.error || "状态更新失败");
      }
    } catch (e) {
      console.error(e);
      alert("网络错误");
    }
  };

  const handleUpdateStatus = (user: any, newStatus: string) => {
    if (newStatus === "disabled") {
      setConfirmConfig({
        isOpen: true,
        title: "停用账号",
        message: (
          <>
            确定要停用用户「
            <span className="font-medium text-slate-700">{user.username}</span>
            」吗？停用后该用户将立即被强制登出且无法再次登录系统。
          </>
        ),
        type: "warning",
        onConfirm: () => executeUpdateStatus(user.id, newStatus),
      });
    } else {
      executeUpdateStatus(user.id, newStatus);
    }
  };

  const executeDeleteUser = async (userId: string) => {
    try {
      const res = await fetch(`/api/users?id=${userId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        fetchUsers();
      } else {
        const err = await res.json();
        alert(err.error || "删除失败");
      }
    } catch (e) {
      console.error(e);
      alert("网络错误");
    }
  };

  const handleDeleteUser = (user: any) => {
    setConfirmConfig({
      isOpen: true,
      title: "确认删除",
      message: (
        <>
          确定要永久删除用户「
          <span className="font-medium text-slate-700">{user.username}</span>
          」吗？此操作不可恢复，所有关联数据也将一并清空！
        </>
      ),
      type: "danger",
      onConfirm: () => executeDeleteUser(user.id),
    });
  };

  return (
    <div className="max-w-6xl mx-auto py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 mb-1">用户管理</h1>
          <p className="text-sm text-slate-500">
            管理系统用户、角色权限和团队协作
          </p>
        </div>
        <button
          onClick={handleOpenInvite}
          className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 hover:shadow-lg hover:shadow-blue-500/20 active:scale-95 transition-all"
        >
          <UserPlus className="h-4 w-4" />
          邀请用户
        </button>
      </div>

      <UserFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        user={editingUser}
        roles={roles}
        projects={projects}
        onSubmit={handleSubmitModal}
      />

      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        onClose={() => setConfirmConfig({...confirmConfig, isOpen: false})}
        title={confirmConfig.title}
        message={confirmConfig.message}
        type={confirmConfig.type}
        onConfirm={confirmConfig.onConfirm}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
            <Users className="h-5 w-5" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {users.length}
          </div>
          <div className="mt-1 text-sm text-slate-500">总用户数</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600">
            <UserCheck className="h-5 w-5" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{activeUsers}</div>
          <div className="mt-1 text-sm text-slate-500">活跃用户</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
            <UserPlus className="h-5 w-5" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {pendingUsers}
          </div>
          <div className="mt-1 text-sm text-slate-500">待审核</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
            <UserX className="h-5 w-5" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {disabledUsers}
          </div>
          <div className="mt-1 text-sm text-slate-500">已停用</div>
        </div>
      </div>

      {/* User List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 p-4 bg-slate-50/50">
          <h2 className="font-semibold text-slate-800">全部用户</h2>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="w-64 rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all"
                placeholder="搜索用户名、邮箱..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-6 py-3.5 font-medium">用户信息</th>
                <th className="px-6 py-3.5 font-medium">角色</th>
                <th className="px-6 py-3.5 font-medium">状态</th>
                <th className="px-6 py-3.5 font-medium">关联项目</th>
                <th className="px-6 py-3.5 font-medium">最后活跃</th>
                <th className="px-6 py-3.5 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    加载中...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    暂无数据
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr
                    key={user.id}
                    className="hover:bg-slate-50/50 transition-colors"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-600 uppercase shrink-0">
                          {user.username[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">
                            {user.username}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {user.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                        {user.role?.name || "未知"}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {user.status === "active" && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                          活跃
                        </span>
                      )}
                      {user.status === "pending" && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-100 px-2.5 py-1 text-xs font-medium text-amber-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500"></span>
                          待审核
                        </span>
                      )}
                      {user.status === "disabled" && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-100 px-2.5 py-1 text-xs font-medium text-rose-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500"></span>
                          已停用
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-xs text-slate-500">
                        {user.role?.name === "超级管理员" ? (
                          <span className="text-emerald-600 font-medium bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">
                            全部项目
                          </span>
                        ) : user.projects?.length > 0 ? (
                          <span className="text-blue-600 font-medium bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                            已分配 ({user.projects.length})
                          </span>
                        ) : (
                          "未分配"
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-xs text-slate-500">
                        {user.lastActiveAt
                          ? format(
                              new Date(user.lastActiveAt),
                              "yyyy-MM-dd HH:mm",
                            )
                          : "-"}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {user.status === "pending" && (
                          <>
                            <button
                              onClick={() => handleUpdateStatus(user, "active")}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 text-emerald-600 hover:bg-emerald-50 hover:shadow-sm transition-all"
                              title="通过审核"
                            >
                              <CheckCircle className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() =>
                                handleUpdateStatus(user, "disabled")
                              }
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 hover:shadow-sm transition-all"
                              title="拒绝"
                            >
                              <XCircle className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleOpenEdit(user)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-blue-600 hover:border-blue-200 hover:shadow-sm transition-all"
                          title="编辑用户"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        {user.status === "active" && (
                          <button
                            onClick={() => handleUpdateStatus(user, "disabled")}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 hover:shadow-sm transition-all"
                            title="停用账号"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        )}
                        {user.status === "disabled" && (
                          <>
                            <button
                              onClick={() => handleUpdateStatus(user, "active")}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-emerald-50 hover:text-emerald-600 hover:border-emerald-200 hover:shadow-sm transition-all"
                              title="重新启用"
                            >
                              <RefreshCw className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteUser(user)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 hover:shadow-sm transition-all"
                              title="永久删除"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
