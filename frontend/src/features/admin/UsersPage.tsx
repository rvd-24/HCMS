import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PersonCell } from "@/components/domain";
import { DropDown } from "@/components/ui/DropDown";
import { Modal } from "@/components/ui/overlays";
import { Badge, Button, Card, Field, Input, Notice, PageHeader, PageLoader, Segmented } from "@/components/ui/primitives";
import { useAuth } from "@/lib/auth";
import { doctorName, fmtDateTime } from "@/lib/format";
import { useDoctors, useSaveUser, useUsers } from "@/lib/queries";
import type { User } from "@/lib/types";

function UserModal({ user, onClose }: { user?: User; onClose: () => void }) {
  const save = useSaveUser();
  const { data: doctors } = useDoctors();
  const [email, setEmail] = useState(user?.email ?? "");
  const [name, setName] = useState(user?.full_name ?? "");
  const [doctorId, setDoctorId] = useState(user?.doctor?.id ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const linkable = doctors?.filter((d) => !d.has_login || d.id === user?.doctor?.id) ?? [];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body: Record<string, unknown> = { email, full_name: name, doctor_id: doctorId || null };
    if (!user) body.password = password;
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
        <Field label="Email" hint="Used to log in. For Google sign-in, use the person's Gmail or Google Workspace address.">
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Full name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Doctor profile" hint="Link it to set this doctor's availability and book them by default. Every login can manage the whole clinic.">
          <DropDown
            value={doctorId}
            onChange={setDoctorId}
            options={[{ value: "", label: "Not a doctor" }, ...linkable.map((d) => ({ value: d.id, label: doctorName(d.full_name) }))]}
          />
        </Field>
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
  const [filter, setFilter] = useState<"all" | "disabled">("all");
  const rows = (data ?? []).filter((u) => filter === "all" || !u.is_active);

  return (
    <>
      <PageHeader
        title="Users & access"
        subtitle="Who can log in to this clinic"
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
            <table className="table-base min-w-[760px]">
              <caption className="sr-only">Logins</caption>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Doctor profile</th>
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
      <p className="mt-3 px-1 text-sm text-ink-faint">Every login sees the whole clinic and can change its settings.</p>
      {editing && <UserModal user={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
