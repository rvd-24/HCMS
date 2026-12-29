// Mirrors backend/prescript/api/serializers.py — keep the two in step.

export type Role = "admin" | "doctor";
export type DoctorStatus = "available" | "in_session" | "off";
export type AppointmentStatus =
  | "requested"
  | "scheduled"
  | "confirmed"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";
export type DocumentKind = "prescription" | "extra_page" | "pharmacy_receipt" | "other" | "scan";
/** Intraoral X-ray of named teeth, or an OPG (panoramic) of the whole mouth. */
export type ScanKind = "xray" | "opg";
export type DocumentStatus = "uploaded" | "processing" | "extracted" | "failed" | "confirmed" | "attached";

export interface DoctorBrief {
  id: string;
  full_name: string;
  specialty: string | null;
  status: DoctorStatus;
}

export interface Contact {
  email: string | null;
  phone_number: string | null;
  whatsapp_number: string | null;
  slack_user_id: string | null;
  teams_upn: string | null;
}

export interface Doctor extends DoctorBrief, Contact {
  department: string | null;
  aliases: string[];
  is_active: boolean;
  has_login: boolean;
  today_count?: number;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  doctor: DoctorBrief | null;
  is_active: boolean;
  /** False for a login that has only ever used Google. */
  has_password: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface PatientBrief {
  id: string;
  mrn: string | null;
  full_name: string;
}

/** "replies_only": answer them, but don't message first. "stopped" is the patient's own STOP. */
export type Consent = "unknown" | "granted" | "replies_only" | "declined" | "stopped";

export interface Patient extends PatientBrief, Contact {
  date_of_birth: string | null;
  /** From the birth date, else worked out from an age in the notes. */
  age: number | null;
  sex: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  /** Null without a WhatsApp number. Only on a single patient, not in lists. */
  whatsapp_consent?: Consent | null;
  visit_count?: number;
  last_visit_date?: string | null;
  next_appointment?: Appointment | null;
  doctors_seen?: number;
  all_medications?: string[];
}

export interface Appointment {
  id: string;
  patient: PatientBrief;
  doctor: DoctorBrief | null;
  start_at: string;
  end_at: string;
  reason: string | null;
  location: string | null;
  status: AppointmentStatus;
  /** In appointment lists: a consultation with none before it on the patient's record. */
  first_consultation?: boolean;
  source: "manual" | "prescription" | "whatsapp";
  origin_visit_id: string | null;
  calendar_event_link: string | null;
  notification_results: Record<string, unknown> | null;
  /** On a patient's request to move a booked visit: its current time. */
  moving_from: string | null;
  notified_at: string | null;
  notes: string | null;
  checked_in_at: string | null;
  completed_at: string | null;
  cancel_reason: string | null;
  created_at: string;
}

export interface NextVisit {
  date: string | null;
  time: string | null;
  reason: string | null;
  location: string | null;
}

export interface ExtractionDraft {
  patient_id: string | null;
  patient_name: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  diagnosis: string | null;
  medications: string[];
  summary: string;
  visit_date: string | null;
  next_visit: NextVisit | null;
}

export interface Extraction {
  draft: ExtractionDraft;
  matched_patient_id: string | null;
  matched_doctor_id: string | null;
  warnings: string[];
  extracted_at: string;
}

export interface DocumentRecord {
  id: string;
  kind: DocumentKind;
  status: DocumentStatus;
  original_filename: string;
  content_type: string | null;
  patient_id: string | null;
  visit_id: string | null;
  parent_id: string | null;
  extraction: Extraction | null;
  error: string | null;
  uploaded_at: string;
  children?: DocumentRecord[];
}

export interface VisitFinding {
  tooth: number;
  status: import("./teeth").ToothStatus;
  /** Still to be done, or not finished. */
  planned: boolean;
  text: string;
}

export interface Visit {
  id: string;
  patient: PatientBrief;
  doctor: DoctorBrief | null;
  doctor_name_raw: string | null;
  clinic_name: string | null;
  visit_date: string | null;
  diagnosis: string | null;
  medications: string[];
  summary: string | null;
  next_visit_note: NextVisit | null;
  documents: DocumentRecord[];
  /** Per tooth, typed in or from an imported record. When empty, the tooth chart reads the notes. */
  findings: VisitFinding[];
  created_at: string;
}

export interface Scan {
  id: string;
  patient_id: string;
  kind: ScanKind;
  /** FDI numbers the image shows; empty for an OPG, which shows every tooth. */
  teeth: number[];
  taken_on: string | null;
  note: string | null;
  /** The image, served at /documents/{document_id}/file. */
  document_id: string;
  original_filename: string;
  created_at: string;
}

export interface PharmacyRequest {
  id: string;
  visit_id: string;
  medications: string[];
  status: "pending" | "sent" | "failed";
  results: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditEvent {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string | null;
  created_at: string;
}

export interface PatientNotification {
  id: number;
  kind: "requested" | "move_requested" | "confirmed" | "cancelled" | "running_late";
  summary: string | null;
  unread: boolean;
  seconds_ago: number;
  appointment: Appointment;
}

export interface TrendPoint {
  date: string;
  booked: number;
  completed: number;
  missed: number;
}

export interface AdminDashboard {
  kpis: {
    today_total: number;
    today_total_yesterday: number;
    checked_in: number;
    completed_today: number;
    upcoming_7d: number;
    pending_review: number;
    patients_total: number;
    visits_30d: number;
  };
  trend: TrendPoint[];
  doctors: Doctor[];
  today: Appointment[];
  activity: AuditEvent[];
}

export interface DoctorDashboard {
  doctor: Doctor | null;
  kpis: {
    today_total: number;
    remaining_today: number;
    waiting: number;
    completed_today: number;
    week_total: number;
    patients_seen: number;
  };
  next_up: Appointment | null;
  today: Appointment[];
  trend: TrendPoint[];
  recent_visits: Visit[];
}

export interface GoogleConnection {
  email: string;
  connected_at: string;
}
/** Codes are Meta's or Twilio's own, as of checked_at. */
export interface WhatsAppConnection {
  via: "twilio" | "meta";
  number: string | null;
  display_name: string | null;
  name_status: string | null;
  /** Switched on and able to send. */
  on: boolean;
  number_status: string | null;
  /** Null when the provider doesn't say. */
  verification: string | null;
  template: string;
  template_problem: string | null;
  /** The number is on and the template approved, so messages go out. */
  ready: boolean;
  checked_at: string;
  connected_at: string;
}

export interface WhatsAppTemplate {
  name: string;
  category: string | null;
  status: string;
  reason: string | null;
  /** The text with sample values filled in. */
  example: string;
  buttons: string[];
  /** The one Prescript sends. */
  used: boolean;
}

export interface Chat {
  id: string;
  number: string;
  profile_name: string | null;
  /** Who the conversation is about now, when that's known. */
  patient: PatientBrief | null;
  /** Everyone on record with this number. */
  patients: PatientBrief[];
  consent: Consent;
  /** Who answers: the assistant, or the clinic's team. */
  mode: "bot" | "staff";
  unread: number;
  /** Set while the patient waits for someone at the clinic. */
  waiting_since: string | null;
  last_message_at: string | null;
  last_text: string | null;
  /** The patient wrote in the last 24 hours, so WhatsApp lets the clinic write freely. */
  open: boolean;
}

export interface ChatMessage {
  id: string;
  /** "clinic" is an automatic notice, such as a reminder. */
  sender: "patient" | "bot" | "staff" | "clinic";
  author: string | null;
  body: string;
  options: string[];
  status: "received" | "handled" | "held" | "queued" | "sending" | "sent" | "delivered" | "read" | "failed";
  error: string | null;
  created_at: string;
}

export interface ChatDetail extends Chat {
  messages: ChatMessage[];
}

export interface OpenSession {
  label: string;
  start: string;
  end: string;
}

export interface VisitType {
  name: string;
  called: string;
  prep_line: string;
  prep_steps: string;
  aftercare: string;
  checkin: boolean;
}

export interface MessagingConfig {
  auto_reply: boolean;
  ai: boolean;
  phone: string;
  address: string;
  maps_url: string;
  privacy_url: string;
  /** Monday is 0. */
  open_days: number[];
  sessions: OpenSession[];
  visit_types: VisitType[];
  choose_doctor: boolean;
  /** No doctor_id: the whole clinic. */
  time_off: { doctor_id: string | null; start: string; end: string }[];
  facts: string;
}

export interface MessagingSetup {
  on: boolean;
  config: MessagingConfig;
  /** Empty until messaging is first turned on. */
  templates: { name: string; title: string; status: string }[];
}

export interface SystemStatus {
  clinic_name: string;
  timezone: string;
  default_slot_minutes: number;
  pharmacy_email: string | null;
  pharmacy_whatsapp: string | null;
  extraction_configured: boolean;
  google_connect_available: boolean;
  /** Example of the message Prescript submits for approval. */
  whatsapp_template: string;
  connections: { google?: GoogleConnection; whatsapp?: WhatsAppConnection };
  email_enabled: boolean;
  email_redirect: string | null;
}
