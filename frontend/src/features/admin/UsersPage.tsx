import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PersonCell } from "@/components/domain";
import { Modal } from "@/components/ui/overlays";
import { Badge, Button, Card, Field, Input, Notice, PageHeader, PageLoader, Segmented, Select } from "@/components/ui/primitives";
import { ROLE_LABEL } from "@/app/navigation";
import { useAuth } from "@/lib/auth";
import { doctorName, fmtDateTime } from "@/lib/format";
import { useDoctors, useSaveUser, useUsers } from "@/lib/queries";
import type { Role, User } from "@/lib/types";

function UserModal({ user, onClose }: { user?: User; onClose: () => void }) {
  const save = useSaveUser();
  const { data: doctors } = useDoctors();
  const [email, setEmail] = useState(user?.email ?? "");
  const [name, setName] = useState(user?.full_name ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "doctor");
  const [doctorId, setDoctorId] = useState(user?.doctor?.id ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const linkable = doctors?.filter((d) => !d.has_login || d.id === user?.doctor?.id) ?? [];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, unknown> = { full_name: name, role, doctor_id: role === "doctor" ? doctorId || null : null };
    if (!user) Object.assign(body, { email, password });
    else if (password) body.password = password;
    save.mutate(
      { id: user?.id, ...body },
      { onSuccess: () => (toast.success(user ? "User updated" : "Login created"), onClose()), onError: (err) => setError(err.message) },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={user ? "Edit user" : "Create login"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="red">{error}</Notice>}
        <Field label="Email">
          <Input type="email" required disabled={!!user} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Full name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        {role === "doctor" && (
          <Field label="Doctor profile" hint="A doctor login sees this doctor's schedule and patients only.">
            <Select required value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">Choose…</option>
              {linkable.map((d) => (
                <option key={d.id} value={d.id}>
                  {doctorName(d.full_name)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={user ? "Reset password" : "Password"} hint={user ? "Leave blank to keep the current password" : "At least 8 characters"}>
          <Input type="text" minLength={8} required={!user} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

export function UsersPage() {
  const { user: me } = useAuth();
  const { data, isLoading } = useUsers();
  const save = useSaveUser();
  const [editing, setEditing] = useState<User | "new" | null>(null);
  const [filter, setFilter] = useState<"all" | Role | "disabled">("all");
  const rows = (data ?? []).filter((u) => (filter === "all" ? true : filter === "disabled" ? !u.is_active : u.role === filter));

  return (
    <>
      <PageHeader
        title="Users & access"
        subtitle="Who can sign in, and what they can see"
        actions={
          <Button icon={UserPlus} onClick={() => setEditing("new")}>
            Create login
          </Button>
        }
      />
      {data && (
        <div className="mb-4">
          <Segmented
            label="Filter logins"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: data.length },
              { value: "admin", label: "Hospital admins", count: data.filter((u) => u.role === "admin").length },
              { value: "doctor", label: "Doctor logins", count: data.filter((u) => u.role === "doctor").length },
              { value: "disabled", label: "Disabled", count: data.filter((u) => !u.is_active).length },
            ]}
          />
        </div>
      )}
      <Card>
        {isLoading ? (
          <PageLoader />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base min-w-[860px]">
              <caption className="sr-only">Logins</caption>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Linked doctor</th>
                  <th>Last sign-in</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <PersonCell name={u.full_name} sub={u.email} />
                    </td>
                    <td className="whitespace-nowrap">{ROLE_LABEL[u.role]}</td>
                    <td className={u.doctor ? undefined : "text-ink-faint"}>{u.doctor ? doctorName(u.doctor.full_name) : "—"}</td>
                    <td className="whitespace-nowrap">{u.last_login_at ? fmtDateTime(u.last_login_at) : <span className="text-ink-faint">Never signed in</span>}</td>
                    <td>{u.is_active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Disabled</Badge>}</td>
                    <td className="space-x-1 whitespace-nowrap text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
                        Edit
                      </Button>
                      {u.id !== me?.id && (
                        <Button
                          size="sm"
                          variant={u.is_active ? "danger" : "secondary"}
                          onClick={() =>
                            save.mutate(
                              { id: u.id, is_active: !u.is_active },
                              { onSuccess: () => toast.success(u.is_active ? "Login disabled" : "Login enabled") },
                            )
                          }
                        >
                          {u.is_active ? "Disable" : "Enable"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-3 px-1 text-sm text-ink-faint">Doctors see only their own schedule and patients. Hospital admins see the whole clinic and can change settings.</p>
      {editing && <UserModal user={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
