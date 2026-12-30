import {
  Archive, ArchiveRestore, ArrowDownWideNarrow, ArrowLeft, ArrowLeftRight, ArrowUp, BadgeCheck, Ban, Bell, Bookmark, BookOpen, Bug, Cable, ChartNoAxesColumn, Check,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleArrowUp, CircleCheck, CircleMinus, CirclePause, CirclePlus, CircleQuestionMark,
  CircleUserRound, ClipboardCheck, Clock, Compass, Copy, Cpu, Database, Download, Ellipsis, ExternalLink, Eye, EyeOff, FileQuestionMark, FileText, Flag, FolderOpen, Funnel,
  Globe, GraduationCap, GripVertical, Headphones, HeartCrack, HeartHandshake, History, Hourglass, Inbox, Info, Languages, Layers, Link, List, ListFilter, Lock, MapPin,
  MapPinPlus, MessageCircle, MessageCirclePlus, MessageSquareWarning, MessagesSquare, Minus, Monitor, Newspaper, Palette, Pencil, Plus, Power, Radar, RefreshCw,
  RefreshCwOff, Rows3, Rss, Search, Server, Settings, Share, Shield, ShieldCheck, ShieldQuestionMark, Smartphone, Sparkles, Square, Star, Tag, ThumbsUp, ToggleLeft, Trash2,
  TriangleAlert, Type, Unlink, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

/** The app's icon name, as in the specs. */
export type IconName = string;

const ICONS: Record<string, LucideIcon> = {
  newspaper: Newspaper, 'newspaper-outline': Newspaper, 'format-list-bulleted': List, 'bookmark-border': Bookmark, bookmark: Bookmark, place: MapPin, 'location-on': MapPin,
  add: Plus, 'add-place': MapPinPlus, 'add-publication': CirclePlus, sort: ArrowDownWideNarrow, 'arrow-back': ArrowLeft, 'arrow-upward': ArrowUp,
  'chevron-right': ChevronRight, 'chevron-left': ChevronLeft, 'expand-more': ChevronDown, 'keyboard-arrow-up': ChevronUp, close: X, cancel: X, check: Check,
  'check-circle': CircleCheck, schedule: Clock, star: Star, 'star-border': Star, 'card-membership': BadgeCheck, block: Ban, 'do-not-disturb-on': Ban,
  'visibility-off': EyeOff, visibility: Eye, 'more-horiz': Ellipsis, feedback: MessageSquareWarning, 'ios-share': Share, layers: Layers, 'open-in-new': ExternalLink,
  archive: Archive, unarchive: ArchiveRestore, 'delete-outline': Trash2, 'remove-circle-outline': CircleMinus, edit: Pencil, 'edit-note': Pencil, 'track-changes': Radar,
  'info-outline': Info, 'help-outline': CircleQuestionMark, quiz: FileQuestionMark, forum: MessagesSquare, 'auto-awesome': Sparkles, 'swap-horiz': ArrowLeftRight,
  warning: TriangleAlert, 'warning-amber': TriangleAlert, 'error-outline': CircleAlert, 'filter-list': ListFilter, 'filter-alt': Funnel, history: History,
  'sync-problem': RefreshCwOff, refresh: RefreshCw, insights: ChartNoAxesColumn, inbox: Inbox, 'outlined-flag': Flag, 'file-download': Download, 'content-copy': Copy,
  'pause-circle-outline': CirclePause, 'toggle-off': ToggleLeft, 'link-off': Unlink, 'heart-broken': HeartCrack, remove: Minus, 'priority-high': CircleArrowUp, lock: Lock,
  'lock-outline': Lock, 'gpp-maybe': ShieldQuestionMark, 'hourglass-empty': Hourglass, language: Languages, translate: Languages, 'notifications-none': Bell,
  computer: Monitor, smartphone: Smartphone, palette: Palette, storage: Database, power: Power, cable: Cable, memory: Cpu, rss: Rss, 'system-update': CircleArrowUp,
  'wifi-off': WifiOff, 'cloud-off': WifiOff, 'volunteer-activism': HeartHandshake, 'chat-bubble-outline': MessageCircle, 'chatbubble-outline': MessageCircle,
  'add-comment': MessageCirclePlus, send: ArrowUp, stop: Square, school: GraduationCap, 'fact-check': ClipboardCheck, 'view-agenda': Rows3, 'thumbs-up-down': ThumbsUp,
  explore: Compass, 'local-library': BookOpen, security: Shield, 'verified-user': ShieldCheck, dns: Server, search: Search, settings: Settings, public: Globe,
  'person-outline': CircleUserRound, 'text-fields': Type, 'folder-open': FolderOpen, 'support-agent': Headphones, 'bug-report': Bug, article: FileText, link: Link,
  'pricetag-outline': Tag, 'drag-indicator': GripVertical,
};

/** Drawn filled, as the app's solid icons. */
const FILLED = new Set(['bookmark', 'star', 'stop']);

export interface IconProps {
  name: IconName;
  size?: 16 | 18 | 20 | 24;
  className?: string;
}
export function Icon({ name, size = 20, className }: IconProps): ReactNode {
  const Glyph = ICONS[name] ?? Circle;
  return <Glyph size={size} strokeWidth={1.8} fill={FILLED.has(name) ? 'currentColor' : 'none'} className={className} aria-hidden />;
}
