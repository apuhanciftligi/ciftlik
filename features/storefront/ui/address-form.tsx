"use client";

/**
 * Customer-facing delivery-address editor.
 *
 * This is where "müşteriden rota için gereken her bilgiyi kendisi girsin"
 * actually happens. For a ROUTE address the customer:
 *
 *   1. picks their street from Google Places (fills il/ilçe/mahalle/cadde/bina
 *      in one tap, so they usually only type the flat number),
 *   2. drags the pin onto their own door,
 *   3. ticks the confirmation.
 *
 * Steps 2–3 are what the van depends on. The confirmation checkbox is required
 * even when the geocoder returned a rooftop-accurate point — the person standing
 * at the address is the only one who can tell us the pin is on the right door,
 * and CLAUDE.md §8 forbids saving an `approximate` coordinate without it. The
 * schema enforces the same rule server-side (source must be "user_pin" when the
 * accuracy is low), so a tampered submit gains nothing.
 *
 * A CARGO address needs none of that — a courier delivers anywhere in Türkiye
 * from the written address alone. Out of the delivery province it gets no map
 * at all (owner decision 2026-10-20), and no pin is looked up or sent. Inside
 * it, the map stays as an optional extra: a pinned Malatya address can take a
 * flexible-only basket on the van (isRouteUpgradeEligible).
 *
 * Every mode opens with one box for the whole address: pasted or typed, it is
 * split into the fields below (pasted-address.ts), and the customer only
 * checks them. Required fields carry a red star; an empty one turns red, with
 * a sentence, once the customer leaves it, pastes, or presses a button.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2Icon, MapPinIcon, MapPinOffIcon } from "lucide-react";

import { AddressAutocomplete } from "@/components/address/address-autocomplete";
import { AddressMapsProvider } from "@/components/address/address-maps-provider";
import { AddressPinCorrector } from "@/components/address/address-pin-corrector";
import { Checkbox } from "@/components/ui/checkbox";
import { geocodeAddressAction } from "@/features/geocoding/application/geocode-address-action";
import { reverseGeocodeAction } from "@/features/geocoding/application/reverse-geocode-action";
import {
  findAddressPlacesAction,
  listAddressDistrictsAction,
  listAddressNeighborhoodsAction,
} from "@/features/storefront/application/find-address-places";
import { saveAddressAction } from "@/features/storefront/application/save-address";
import { ShopButton } from "@/features/storefront/ui/kit/shop-button";
import { ShopInput, ShopTextarea } from "@/features/storefront/ui/kit/shop-field";
import { ChoiceList, type Choice } from "@/features/storefront/ui/choice-list";
import { revealField } from "@/features/storefront/ui/reveal-field";
import { DETACHED_HOUSE_APARTMENT_NO } from "@/features/storefront/domain/customer-address.schema";
import {
  CHECKOUT_TARGETS,
  type MissingField,
} from "@/features/storefront/domain/checkout-missing";
import { parsePastedAddress } from "@/features/storefront/domain/pasted-address";
import {
  DELIVERY_PROVINCE,
  DELIVERY_PROVINCE_CENTER,
} from "@/features/storefront/domain/storefront.config";
import {
  TR_PROVINCES,
  findTurkishProvince,
  isSameProvince,
  normalizeProvince,
} from "@/shared/geo/tr-province";
import { composeGeocoderQuery, hasGeocodableShape } from "@/shared/utils/address";

import type { ParsedAddress } from "@/components/address/address-autocomplete";
import type { SavedAddress } from "@/features/storefront/application/list-addresses";
import type { CoordinateAccuracy, CoordinateSource } from "@/shared/geo/coordinate";
import type { PlaceCandidate } from "@/shared/geo/tr-places";

/** The fields this form collects, before anything is persisted. */
export interface CollectedAddress {
  label: string;
  city: string;
  district: string;
  neighborhood: string;
  street: string;
  building_no: string;
  apartment_no: string;
  postal_code: string;
  description: string;
  lat: number;
  lng: number;
  source: CoordinateSource;
  accuracy: CoordinateAccuracy;
}

export interface AddressFormProps {
  /**
   * `route` / `cargo` follow the basket at checkout. `auto` is the account
   * address book, which has no basket: the address itself decides — route
   * inside the delivery province, cargo out of it. Hard-coding `route` there
   * sent an İstanbul customer's pin to the service-area check and refused the
   * address with "teslimat bölgemizin dışında", while checkout (cargo basket)
   * accepted the very same address.
   */
  mode: "route" | "cargo" | "auto";
  mapsKey: string | undefined;
  /**
   * Present when editing an address that already has values — a saved address
   * (has `id`/`is_primary`/`geo_verified`) or a guest's already-collected
   * address (has none of those; nothing is persisted yet). Either way the
   * form pre-fills from it instead of opening blank, which is what "Adresi
   * düzenle" promises.
   */
  initial?: SavedAddress | CollectedAddress;
  onSaved: (addressId: string) => void;
  onCancel?: () => void;
  /**
   * Guest checkout: hand the collected fields UP instead of saving them.
   *
   * A guest has no `customers` row yet — `upsert_customer_address` resolves the
   * customer from `auth_user_id` and would raise P0002 — so their address cannot
   * exist before the order does. It travels with the order submit instead, and
   * `place_guest_order` writes customer, address and order in one transaction.
   * When set, `onSaved` is never called and nothing is persisted here.
   *
   * Called LIVE, with no button (owner decision 2026-10-20: the address goes in
   * as the customer types it): the complete address once every required field
   * is filled (and, for a route basket, the pin confirmed), otherwise `null`
   * plus what is still missing (name, field id, sentence), which the checkout
   * lists next to its submit button. Must be referentially stable — it is an
   * effect dependency.
   */
  onCollect?: (
    address: CollectedAddress | null,
    missing: readonly MissingField[],
  ) => void;
  /** Collect mode: mark the missing fields red, each with its sentence. The
   *  checkout turns this on once the customer has pressed its submit button. */
  showMissing?: boolean;
  /** Route mode: where "konumumu bulamıyorum" sends the customer (the
   *  checkout's WhatsApp order link). */
  helpHref?: string;
  /**
   * Collect mode: the server's "outside the service area" answer for the
   * address as collected, or null. Shown where the "Konum onaylandı. Kurye bu
   * noktaya gelecek." box would be — beside it, the refusal read as the site
   * contradicting itself. A save's own refusal (account path) lands there too.
   */
  outsideArea?: string | null;
}

/** Scroll targets for the checkout's "what is missing" list. */
const MAP_ID = "af-map";
const CONFIRM_ID = "af-confirm";

interface FormFields {
  label: string;
  city: string;
  district: string;
  neighborhood: string;
  street: string;
  building_no: string;
  apartment_no: string;
  postal_code: string;
  description: string;
}

/** The İl → İlçe → Mahalle lists, each opened under its own field. */
type PickerKind = "city" | "district" | "neighborhood";

/** İl list, owner's order (2026-12-05): our own province, then the three
 *  biggest cities, then the rest alphabetically. */
const TOP_CITIES = [DELIVERY_PROVINCE, "Ankara", "İstanbul", "İzmir"];
const CITY_CHOICES: readonly Choice[] = [
  ...TOP_CITIES,
  ...TR_PROVINCES.filter((name) => !TOP_CITIES.some((top) => isSameProvince(name, top))),
].map((name) => ({ key: name, label: name }));

const neighborhoodChoiceKey = (place: PlaceCandidate) =>
  `${place.neighborhood}|${place.postal_code}`;

/** What a mahalle lookup was asked; `fromDescription` when the mahalle was
 *  taken from the paste's leftover text rather than a "Mah." phrase. */
interface PlaceLookup {
  neighborhood?: string | undefined;
  district?: string | undefined;
  city?: string | undefined;
  fromDescription?: string | undefined;
}

const emptyFields: FormFields = {
  label: "",
  city: "",
  district: "",
  neighborhood: "",
  street: "",
  building_no: "",
  apartment_no: "",
  postal_code: "",
  description: "",
};

export function AddressForm({
  mode,
  mapsKey,
  initial,
  onSaved,
  onCancel,
  onCollect,
  showMissing = false,
  helpHref,
  outsideArea = null,
}: AddressFormProps) {
  const [fields, setFields] = useState<FormFields>(
    initial
      ? {
          label: initial.label ?? "",
          city: initial.city,
          district: initial.district,
          neighborhood: initial.neighborhood,
          street: initial.street,
          building_no: initial.building_no,
          apartment_no: initial.apartment_no,
          postal_code: initial.postal_code,
          description: initial.description,
        }
      : // Only a route form starts on the delivery province — there it is the
        // only valid answer. `auto` must start blank: its mode FOLLOWS the
        // city, so a pre-filled "Malatya" kept an İstanbul customer who never
        // touched İl in route mode, the forward geocode then pinned their real
        // (İstanbul) door, and saving it was refused as outside the zone.
        { ...emptyFields, city: mode === "route" ? DELIVERY_PROVINCE : "" },
  );
  const [pin, setPin] = useState<{
    lat: number;
    lng: number;
    accuracy: CoordinateAccuracy;
    source: CoordinateSource;
  }>(
    initial && initial.lat !== 0
      ? {
          lat: initial.lat,
          lng: initial.lng,
          accuracy: initial.accuracy,
          source: initial.source,
        }
      : { lat: 0, lng: 0, accuracy: "unknown", source: "user_pin" },
  );
  const [detached, setDetached] = useState(
    initial?.apartment_no === DETACHED_HOUSE_APARTMENT_NO,
  );
  // Editing an already-verified SAVED address starts confirmed (geo_verified
  // says so explicitly). A guest's CollectedAddress has no such flag, but if
  // it already carries a pin it could only have gotten here already confirmed
  // — the confirm step required that the first time — so a pin implies confirmed. A
  // brand new address (no `initial` at all) never starts confirmed.
  const [confirmed, setConfirmed] = useState(
    initial
      ? "geo_verified" in initial
        ? Boolean(initial.geo_verified)
        : initial.lat !== 0 || initial.lng !== 0
      : false,
  );
  const [error, setError] = useState<string | null>(null);
  /** A save refused for where the pin is (see `outsideArea`). Cleared by the
   *  next save and by moving the pin, which is the fix it asks for. */
  const [savedOutsideArea, setSavedOutsideArea] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Red marks show per field once the customer has left it (`touched`), and on
  // every field after a paste or a pressed save button.
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteNote, setPasteNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pasteApplied, setPasteApplied] = useState(false);
  const lastPasted = useRef("");
  /** Places a written mahalle can mean, when there are several (see
   *  lookUpPlace); shown under the box it was written in. */
  const [placeChoices, setPlaceChoices] = useState<{
    anchor: "paste" | "neighborhood";
    query: PlaceLookup;
    places: readonly PlaceCandidate[];
  } | null>(null);
  const placeSeq = useRef(0);
  /** The Mahalle value last looked up, so leaving the field again unchanged
   *  (or after a pick filled it) asks nothing. */
  const lastPlaceLookup = useRef(initial?.neighborhood ?? "");
  /** The open İl / İlçe / Mahalle list, and whether the customer has typed in
   *  its field since it opened — only then does the field's text narrow it, so
   *  tapping an already filled "Malatya" still shows all 81. */
  const [picker, setPicker] = useState<PickerKind | null>(null);
  const [pickerTyped, setPickerTyped] = useState(false);
  /** A list closed with "kendim yazacağım" stays closed while its field keeps
   *  the focus; it opens again once the customer comes back to the field. */
  const [pickerDismissed, setPickerDismissed] = useState<PickerKind | null>(null);
  /** Where to go once a closed list is gone (see the effect after the pick
   *  handlers): measured before, the field sat a whole list lower. */
  const revealAfterRender = useRef<{ id: string; focus: boolean } | null>(null);
  const [districtList, setDistrictList] = useState<{
    city: string;
    districts: readonly string[];
  } | null>(null);
  const [neighborhoodList, setNeighborhoodList] = useState<{
    key: string;
    places: readonly PlaceCandidate[];
  } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  // Guards against a slow lookup landing after a newer one and overwriting
  // state with a stale result. Shared by both directions of the map/fields
  // sync (pin → fields reverse geocode, and fields → pin forward geocode)
  // since either can race the other and both write to the same state.
  const lookupSeq = useRef(0);

  const set = (patch: Partial<FormFields>) =>
    setFields((prev) => ({ ...prev, ...patch }));

  const hasPin = pin.lat !== 0 || pin.lng !== 0;
  const effectiveMode: "route" | "cargo" =
    mode === "auto"
      ? isSameProvince(fields.city, DELIVERY_PROVINCE)
        ? "route"
        : "cargo"
      : mode;
  const needsPin = effectiveMode === "route";
  // Guest checkout (onCollect set) requires all address fields, not just route mode.
  const requiresAllFields = !!onCollect;
  const doorRequired = needsPin || requiresAllFields;
  // The map exists for a route address, and for a cargo one only inside the
  // delivery province — out of it a pin serves nothing (a cargo courier needs
  // none, and the van never goes there), so none is shown, looked up or sent.
  const showMap = needsPin || isSameProvince(fields.city, DELIVERY_PROVINCE);
  const pinUsed = showMap && hasPin;

  // ---- İl → İlçe → Mahalle lists (PTT, find-address-places.ts) -------------
  // A field holding a name from the list (typed, pasted, picked or filled by
  // the map) loads the next list; anything else stays free text, so an old
  // saved address or a mahalle PTT does not know yet still works.
  const listedCity = findTurkishProvince(fields.city.trim());
  const districts =
    listedCity && districtList?.city === listedCity ? districtList.districts : null;
  const listedDistrict =
    districts?.find((name) => normalizeProvince(name) === normalizeProvince(fields.district)) ??
    null;
  const neighborhoodKey = listedCity && listedDistrict ? `${listedCity}|${listedDistrict}` : null;
  const neighborhoods =
    neighborhoodKey && neighborhoodList?.key === neighborhoodKey ? neighborhoodList.places : null;
  // A delivery basket only goes to our province: its İl is not a choice.
  const cityLocked = mode === "route" && isSameProvince(fields.city, DELIVERY_PROVINCE);

  useEffect(() => {
    if (!listedCity) return;
    let live = true;
    void listAddressDistrictsAction(listedCity).then(({ districts: list }) => {
      if (live) setDistrictList({ city: listedCity, districts: list });
    });
    return () => {
      live = false;
    };
  }, [listedCity]);
  useEffect(() => {
    if (!listedCity || !listedDistrict) return;
    let live = true;
    void listAddressNeighborhoodsAction({ city: listedCity, district: listedDistrict }).then(
      ({ neighborhoods: list }) => {
        if (live) setNeighborhoodList({ key: `${listedCity}|${listedDistrict}`, places: list });
      },
    );
    return () => {
      live = false;
    };
  }, [listedCity, listedDistrict]);

  // ---- Guest checkout: live collection (see `onCollect`) ---------------------
  const collected = useMemo<CollectedAddress>(
    () => ({
      ...fields,
      apartment_no: detached ? DETACHED_HOUSE_APARTMENT_NO : fields.apartment_no,
      lat: pinUsed ? pin.lat : 0,
      lng: pinUsed ? pin.lng : 0,
      accuracy: pin.accuracy,
      source: pin.source,
    }),
    [fields, detached, pinUsed, pin],
  );
  // The fields the inputs below mark `required`, in the order the customer
  // meets them on screen (fields first, the map last), named the way their
  // labels read.
  const collectMissing = useMemo<readonly MissingField[]>(() => {
    const missing: MissingField[] = [];
    const need = (value: string, label: string, target: string, message: string) => {
      if (value.trim() === "") missing.push({ label, target, message });
    };
    need(fields.city, "İl", "af-city", "İlinizi listeden seçin.");
    need(fields.district, "İlçe", "af-district", "İlçenizi listeden seçin.");
    need(fields.neighborhood, "Mahalle", "af-neighborhood", "Mahallenizi listeden seçin veya yazın.");
    if (doorRequired) {
      need(fields.street, "Cadde / Sokak", "af-street", "Cadde veya sokak adını yazın.");
      need(fields.building_no, "Bina no", "af-building", "Bina numarasını yazın.");
      if (!detached) {
        need(
          fields.apartment_no,
          "Daire no",
          "af-apartment",
          "Daire numarasını yazın. Müstakil evse alttaki kutuyu işaretleyin.",
        );
      }
    }
    if (needsPin && !hasPin) {
      missing.push({
        label: "haritadan teslimat konumu",
        target: MAP_ID,
        message: "Haritada evinizin yerine dokunun.",
      });
    }
    if (needsPin && hasPin && !confirmed) {
      missing.push({
        label: "haritadaki konumun onayı",
        target: CONFIRM_ID,
        message: 'Haritadaki konum doğruysa "Evet, evim burası" düğmesine basın.',
      });
    }
    return missing;
  }, [fields, detached, doorRequired, needsPin, hasPin, confirmed]);
  /** Field id → sentence for every missing field the customer should see as
   *  red now: all of them after a pressed button (the checkout's, via
   *  `showMissing`, or this form's save) — the text fields also after a paste
   *  or once left empty. The map marks wait for a button: the pin is placed
   *  for them a moment after the address is typed. */
  const missingByTarget = useMemo(() => {
    const everything = (onCollect !== undefined && showMissing) || saveAttempted;
    const byTarget = new Map<string, string>();
    for (const field of collectMissing) {
      const isMap = field.target === MAP_ID || field.target === CONFIRM_ID;
      const visible =
        everything || (!isMap && (pasteApplied || touched.has(field.target)));
      if (visible && !byTarget.has(field.target)) byTarget.set(field.target, field.message);
    }
    return byTarget;
  }, [onCollect, showMissing, saveAttempted, pasteApplied, touched, collectMissing]);
  const touch = (id: string) =>
    setTouched((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));

  /**
   * A written mahalle (or ilçe) → il, ilçe and posta kodu, from PTT's list
   * (find-address-places.ts). One answer fills the fields; several open a
   * list to pick from; none leaves the fields as written.
   */
  async function lookUpPlace(query: PlaceLookup, anchor: "paste" | "neighborhood") {
    const seq = ++placeSeq.current;
    const { places } = await findAddressPlacesAction({
      neighborhood: query.neighborhood,
      district: query.district,
      city: query.city,
    });
    if (seq !== placeSeq.current) return; // a newer lookup already won
    const only = places.length === 1 ? places[0] : undefined;
    if (only) {
      applyPlace(only, query);
      setPlaceChoices(null);
    } else {
      setPlaceChoices(places.length > 1 ? { anchor, query, places } : null);
    }
  }

  function applyPlace(place: PlaceCandidate, query: PlaceLookup) {
    setFields((prev) => ({
      ...prev,
      city: place.city,
      district: place.district,
      neighborhood:
        place.kind === "neighborhood"
          ? place.neighborhood
          : // "Sarıyer Mahallesi" that turned out to be the ilçe: the Mahalle
            // box held the ilçe's name, so it is emptied for the real one.
            query.neighborhood
            ? ""
            : prev.neighborhood,
      postal_code:
        place.postal_code !== ""
          ? place.postal_code
          : prev.district === place.district
            ? prev.postal_code
            : "",
      // A mahalle found in the leftover text ("Bahçelievler, No 5") was
      // copied to Adres tarifi by the paste; it now has its own box.
      description:
        query.fromDescription && place.kind === "neighborhood"
          ? prev.description
              .split(", ")
              .filter((part) => part !== query.fromDescription)
              .join(", ")
          : prev.description,
    }));
    lastPlaceLookup.current = place.kind === "neighborhood" ? place.neighborhood : "";
  }

  function pickPlace(place: PlaceCandidate) {
    if (!placeChoices) return;
    applyPlace(place, placeChoices.query);
    setPlaceChoices(null);
  }

  /** Leaving the Mahalle box: look up what was typed there, narrowed by the
   *  il / ilçe already filled in. */
  function lookUpNeighborhoodField() {
    const neighborhood = fields.neighborhood.trim();
    if (neighborhood === "" || neighborhood === lastPlaceLookup.current) return;
    lastPlaceLookup.current = neighborhood;
    void lookUpPlace(
      {
        neighborhood,
        district: fields.district.trim() || undefined,
        city: fields.city.trim() || undefined,
      },
      "neighborhood",
    );
  }

  function openPicker(kind: PickerKind) {
    if (pickerDismissed === kind || (kind === "city" && cityLocked)) return;
    if (picker !== kind) {
      setPicker(kind);
      setPickerTyped(false);
    }
  }

  /** Typing in a list's field narrows that list (and opens it). */
  function typeInPicker(kind: PickerKind, patch: Partial<FormFields>) {
    set(patch);
    openPicker(kind);
    setPickerTyped(true);
  }

  /** After a pick the next list opens by itself and scrolls into view —
   *  without focusing its field, which would raise the phone keyboard over it. */
  function openNextPicker(next: PickerKind, fieldId: string) {
    setPicker(next);
    setPickerTyped(false);
    setPickerDismissed(null);
    revealAfterRender.current = { id: fieldId, focus: false };
  }

  function dismissPicker(kind: PickerKind) {
    setPicker(null);
    setPickerDismissed(kind);
  }

  // A new il or ilçe empties what hung below it: Battalgazi's mahalles mean
  // nothing in Yüreğir.
  function pickCity(city: string) {
    setFields((prev) =>
      isSameProvince(prev.city, city)
        ? { ...prev, city }
        : { ...prev, city, district: "", neighborhood: "", postal_code: "" },
    );
    openNextPicker("district", "af-district");
  }

  function pickDistrict(district: string) {
    setFields((prev) =>
      normalizeProvince(prev.district) === normalizeProvince(district)
        ? { ...prev, district }
        : { ...prev, district, neighborhood: "", postal_code: "" },
    );
    openNextPicker("neighborhood", "af-neighborhood");
  }

  function pickNeighborhood(key: string) {
    const place = neighborhoods?.find((candidate) => neighborhoodChoiceKey(candidate) === key);
    if (!place) return;
    set({ neighborhood: place.neighborhood, postal_code: place.postal_code });
    lastPlaceLookup.current = place.neighborhood;
    setPicker(null);
    // Next comes the street, which is typed: the keyboard is wanted now.
    revealAfterRender.current = { id: "af-street", focus: true };
  }

  useEffect(() => {
    const target = revealAfterRender.current;
    if (!target) return;
    revealAfterRender.current = null;
    if (target.focus) {
      revealField(target.id);
      return;
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(target.id)
      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
  }, [picker]);

  /** A field and its list share `data-picker`; focus landing anywhere else
   *  closes the open list. */
  function closePickerOnFocusElsewhere(target: EventTarget) {
    const owner =
      target instanceof HTMLElement
        ? target.closest<HTMLElement>("[data-picker]")?.dataset.picker
        : undefined;
    if (owner !== picker) setPicker(null);
    if (owner !== pickerDismissed) setPickerDismissed(null);
  }

  function pickerPanel(kind: PickerKind) {
    if (picker !== kind || saving) return null;
    if (kind === "city") {
      return (
        <ChoiceList
          heading="İlinizi seçin"
          choices={CITY_CHOICES}
          query={pickerTyped ? fields.city : ""}
          onPick={pickCity}
          onDismiss={() => dismissPicker("city")}
          dismissLabel="Listeyi kapat"
        />
      );
    }
    if (kind === "district") {
      return (
        <ChoiceList
          heading="İlçenizi seçin"
          choices={(districts ?? []).map((name) => ({ key: name, label: name }))}
          query={pickerTyped ? fields.district : ""}
          status={
            !listedCity
              ? "Önce ilinizi listeden seçin."
              : districts === null
                ? "İlçeler yükleniyor…"
                : undefined
          }
          onPick={pickDistrict}
          onDismiss={() => dismissPicker("district")}
          dismissLabel="İlçem listede yok, kendim yazacağım"
        />
      );
    }
    return (
      <ChoiceList
        heading="Mahallenizi seçin"
        choices={(neighborhoods ?? []).map((place) => ({
          key: neighborhoodChoiceKey(place),
          label: place.neighborhood,
          detail: place.postal_code ? `Posta kodu ${place.postal_code}` : undefined,
        }))}
        query={pickerTyped ? fields.neighborhood : ""}
        status={
          !listedDistrict
            ? listedCity
              ? "Önce ilçenizi listeden seçin."
              : "Önce il ve ilçenizi listeden seçin."
            : neighborhoods === null
              ? "Mahalleler yükleniyor…"
              : undefined
        }
        onPick={pickNeighborhood}
        onDismiss={() => dismissPicker("neighborhood")}
        dismissLabel="Mahallem listede yok, kendim yazacağım"
      />
    );
  }

  /** "Bahçelievler exists in N places — which is yours?" (see lookUpPlace). */
  function placeChoicesPanel() {
    if (!placeChoices) return null;
    const { query, places } = placeChoices;
    const asked = query.neighborhood ?? query.district ?? "";
    return (
      <ChoiceList
        heading={`“${asked}” adında ${places.length} yer var. Sizinki hangisi?`}
        choices={places.map((place, index) => ({
          key: String(index),
          label: place.kind === "district" ? `${place.district} (ilçe)` : place.neighborhood,
          detail: [
            place.kind === "district" ? place.city : `${place.district} / ${place.city}`,
            place.postal_code,
          ]
            .filter(Boolean)
            .join(" · "),
        }))}
        onPick={(key) => {
          const place = places[Number(key)];
          if (place) pickPlace(place);
        }}
        onDismiss={() => setPlaceChoices(null)}
      />
    );
  }

  /** Split a pasted / typed open address into the fields (pasted-address.ts).
   *  Only what it found is overwritten; the customer then checks every field. */
  function applyPasted(text: string) {
    if (text.trim() === "" || text === lastPasted.current) return;
    lastPasted.current = text;
    const parsed = parsePastedAddress(text);
    const patch: Partial<FormFields> = {};
    for (const key of [
      "city",
      "district",
      "neighborhood",
      "street",
      "building_no",
      "apartment_no",
      "postal_code",
    ] as const) {
      const value = parsed[key];
      if (value) patch[key] = value;
    }
    if (Object.keys(patch).length === 0 && !parsed.description) {
      setPasteNote({
        ok: false,
        text: "Bu yazıdan adres bilgisi ayıramadık. Lütfen aşağıdaki kutucukları doldurun.",
      });
      return;
    }
    setFields((prev) => ({
      ...prev,
      ...patch,
      description:
        parsed.description && prev.description.trim() === ""
          ? parsed.description
          : prev.description,
    }));
    if (patch.apartment_no) setDetached(false);
    // A new address is a new place: drop the old pin so the lookup below
    // places it afresh (and a route address asks to be confirmed again).
    setPin({ lat: 0, lng: 0, accuracy: "unknown", source: "user_pin" });
    setConfirmed(false);
    setPasteApplied(true);
    setPasteNote({
      ok: true,
      text: "Adresinizi aşağıdaki kutucuklara yerleştirdik. Lütfen kontrol edin; kırmızı işaretli kutucuk varsa tamamlayın.",
    });

    // "Bahçelievler, No 5" has no "Mah.": a short word-only part the parser
    // could not place may still be the mahalle — the lookup says whether it is.
    const fromDescription =
      !parsed.neighborhood && !parsed.district
        ? parsed.description
            ?.split(", ")
            .find((part) => !/\d/.test(part) && part.length <= 40)
        : undefined;
    const neighborhood = parsed.neighborhood ?? fromDescription;
    if (neighborhood || parsed.district) {
      lastPlaceLookup.current = neighborhood ?? "";
      void lookUpPlace(
        {
          neighborhood,
          district: parsed.district,
          // A delivery basket can only go to our province.
          city: parsed.city ?? (needsPin ? DELIVERY_PROVINCE : undefined),
          fromDescription: parsed.neighborhood ? undefined : fromDescription,
        },
        "paste",
      );
    } else {
      setPlaceChoices(null);
    }
  }
  /** aria wiring + blur tracking for a field that may be shown as missing. */
  const invalid = (id: string) => ({
    onBlur: () => touch(id),
    ...(missingByTarget.has(id)
      ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` }
      : {}),
  });
  useEffect(() => {
    if (!onCollect) return;
    onCollect(collectMissing.length === 0 ? collected : null, collectMissing);
  }, [onCollect, collected, collectMissing]);

  function applySuggestion(place: ParsedAddress) {
    // Same blank-keeps-old-value rule as fillFromPin: a search result that
    // only resolves to province/district level must not wipe out a
    // neighborhood/street the map (or a previous search) already filled in.
    // This is what lets "Malatya Akçadağ Bahri" + a map pick, or the other
    // order, both land on the same address instead of one overwriting the
    // other's fields with blanks.
    set({
      city: place.city || fields.city,
      district: place.district || fields.district,
      neighborhood: place.neighborhood || fields.neighborhood,
      street: place.street || fields.street,
      building_no: place.building_no,
      postal_code: place.postal_code,
    });
    if (place.lat !== 0 || place.lng !== 0) {
      // A geocoder hit is a starting point, not a confirmation — the customer
      // still has to look at the map and say "yes, that's my door".
      setPin({
        lat: place.lat,
        lng: place.lng,
        accuracy: "rooftop",
        source: "geocoded_manual",
      });
      setConfirmed(false);
    }
  }

  /**
   * Dropped pin → filled fields.
   *
   * Anything Google names is overwritten — the pin is the newer statement of
   * intent, and the customer can still edit every field afterwards. What it
   * does with a BLANK differs by field, on purpose:
   *
   *   - bina no / posta kodu are point-specific, so a blank clears them.
   *     Carrying the previous door's number over to a new pin is the one error
   *     a customer would not think to check.
   *   - il / ilçe / mahalle / cadde keep their old value when Google returns
   *     nothing. These are required, and silently emptying them would turn a
   *     thin geocoder result into a form that refuses to save.
   *
   * `label` and `description` are the customer's own words and never touched.
   *
   * A failure is deliberately soft — the pin still stands and the fields stay
   * editable, so a Google outage costs precision, not the order.
   */
  const fillFromPin = useCallback(async (lat: number, lng: number) => {
    const seq = ++lookupSeq.current;
    setLookupError(null);
    const result = await reverseGeocodeAction({ lat, lng });
    if (seq !== lookupSeq.current) return; // a newer pin already won

    if (!result.ok) {
      setLookupError(result.message);
      return;
    }
    const a = result.address;
    setFields((prev) => ({
      ...prev,
      city: a.city || prev.city,
      district: a.district || prev.district,
      neighborhood: a.neighborhood || prev.neighborhood,
      street: a.street || prev.street,
      building_no: a.building_no,
      postal_code: a.postal_code,
    }));
  }, []);

  /**
   * Stable by design — `AddressPinCorrector` is memoized, and an inline arrow
   * here would give it a new prop on every keystroke and defeat that entirely.
   * Everything it touches is a setter or a ref, so it needs no dependencies.
   *
   * A guest's pin only moves the pin. `reverseGeocodeAction` requires a session
   * (every miss is a paid Google call), so asking anyway printed "Oturum
   * bulunamadı" under a map that otherwise worked. Owner decision 2026-11-24:
   * guests do not get pin → fields; they type the address, which they must do
   * in full anyway (`requiresAllFields`).
   */
  const fillsFromPin = onCollect === undefined; // `onCollect` = guest checkout
  const handlePinChange = useCallback(
    (next: { lat: number; lng: number; source: CoordinateSource }) => {
      setPin({
        lat: next.lat,
        lng: next.lng,
        accuracy: "rooftop",
        source: next.source,
      });
      setConfirmed(false);
      setSavedOutsideArea(null);
      if (fillsFromPin) void fillFromPin(next.lat, next.lng);
    },
    [fillFromPin, fillsFromPin],
  );

  /**
   * Typed fields → moved pin, the other half of the map/fields sync.
   *
   * A customer typing "Malatya, Akçadağ, Bahri..." by hand (no search, no map
   * tap yet) previously left the map sitting on the province-wide default
   * center — there was no path from typing to a pin at all. Once il + ilçe +
   * (mahalle or cadde) are present, this debounces a forward geocode and
   * drops the pin there, same as the admin customer form already does.
   *
   * Stops the moment the customer takes over the pin themselves — by tapping
   * the map, dragging it, or picking a search suggestion (`source` becomes
   * `"user_pin"` / `"geocoded_manual"`). From then on typing only edits text;
   * it never yanks a deliberately placed pin out from under them. `building_no`
   * is included because it sharpens the geocode; `apartment_no`/`postal_code`/
   * `label`/`description` are excluded so those keystrokes don't burn a Google
   * call for no positional gain (CLAUDE.md §8 quota discipline).
   */
  useEffect(() => {
    const parts = {
      city: fields.city,
      district: fields.district,
      neighborhood: fields.neighborhood,
      street: fields.street,
      building_no: fields.building_no,
    };
    // Out of the delivery province there is no map and no use for a pin, so
    // no Google call either (CLAUDE.md §8).
    if (!showMap) return;
    if (!hasGeocodableShape(parts)) return;
    if (hasPin && pin.source !== "geocoded_auto") return;

    const timer = setTimeout(async () => {
      const seq = ++lookupSeq.current;
      const result = await geocodeAddressAction(composeGeocoderQuery(parts));
      if (seq !== lookupSeq.current) return; // a newer edit/pin already won
      if (!result.ok) return; // soft-fail — the customer can still tap the map by hand

      setPin({
        lat: result.lat,
        lng: result.lng,
        accuracy: result.accuracy,
        source: "geocoded_auto",
      });
      setConfirmed(false);
    }, 600);

    return () => clearTimeout(timer);
  }, [
    fields.city,
    fields.district,
    fields.neighborhood,
    fields.street,
    fields.building_no,
    showMap,
    hasPin,
    pin.source,
  ]);

  async function submit() {
    setError(null);
    setSavedOutsideArea(null);
    // Never a greyed-out button: a missing field is shown and jumped to.
    const firstMissing = collectMissing[0];
    if (firstMissing) {
      setSaveAttempted(true);
      revealField(firstMissing.target);
      return;
    }

    // Only a SAVED address (from AddressPicker's "Düzenle") has an id/is_primary
    // to carry forward — a guest's CollectedAddress never reaches here at all:
    // in collect mode there is no button, the effect above hands it up live.
    const savedInitial = initial && "id" in initial ? initial : undefined;

    setSaving(true);
    const result = await saveAddressAction({
      addressId: savedInitial?.id ?? null,
      mode: effectiveMode,
      // Editing keeps whatever the address already was. A NEW one does not
      // claim the default: `upsert_customer_address` already promotes the very
      // first address on its own, so forcing it here only meant that adding a
      // one-off address (a gift, a work drop) silently moved the default —
      // and the next checkout then preselected the address least likely to be
      // wanted. Choosing it for THIS order is the picker's job, not a flag on
      // the row.
      makePrimary: savedInitial ? savedInitial.is_primary : false,
      address: {
        ...fields,
        apartment_no: detached
          ? DETACHED_HOUSE_APARTMENT_NO
          : fields.apartment_no,
        // Sent in both modes inside the delivery province: a cargo order does
        // not need the pin, but the address book keeps it, so the same address
        // can serve a fresh-product order later instead of being rejected for
        // "no pin". Out of the province there is no map and no pin to send.
        ...(pinUsed
          ? {
              lat: pin.lat,
              lng: pin.lng,
              accuracy: pin.accuracy,
              source: pin.source,
            }
          : {}),
      },
    });
    setSaving(false);

    if (result.status === "success") {
      onSaved(result.addressId);
      return;
    }
    if (result.status === "validation_error" && result.outsideArea) {
      setSavedOutsideArea(result.message);
    } else if (result.status === "validation_error" || result.status === "error") {
      setError(result.message);
    }
  }

  // Shown below the map, outside it (so a map that failed to load cannot
  // hide it), and it withdraws the "Konum onaylandı" box it contradicts.
  const locationRefusal = outsideArea ?? savedOutsideArea;

  const mapBlock = (
    <AddressMapsProvider
      apiKey={mapsKey}
      fallback={
        needsPin ? (
          <p className="rounded-2xl border border-destructive/40 bg-(--shop-red-soft) p-4 text-base leading-relaxed font-semibold text-destructive">
            {`Harita yüklenemedi. ${DELIVERY_PROVINCE} içi teslimat için konum onayı gerektiğinden şu an bu adres kaydedilemiyor.`}
          </p>
        ) : (
          // Cargo does not depend on the map, so a missing key is a downgrade,
          // not a dead end: the fields below are still fully usable by hand.
          <p className="rounded-2xl bg-muted p-4 text-base leading-relaxed text-foreground">
            Harita şu an kullanılamıyor — adres alanlarını elle
            doldurabilirsiniz.
          </p>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {/* Map first: picking the point is the fast path, and it fills every
            field below, so the customer edits pre-filled text instead of
            typing an address from scratch on a phone. */}
        <div id={MAP_ID} className="flex flex-col gap-2">
        <AddressPinCorrector
          lat={hasPin ? pin.lat : DELIVERY_PROVINCE_CENTER.lat}
          lng={hasPin ? pin.lng : DELIVERY_PROVINCE_CENTER.lng}
          hasPin={hasPin}
          accuracy={pin.accuracy}
          // The customer placed this pin on their own door — that is what
          // lets an approximate geocode be accepted at all (CLAUDE.md §8).
          pinSource="user_pin"
          hint={
            !hasPin
              ? "Haritada teslimat konumunuzu seçin — adres bilgileri otomatik doldurulsun."
              : needsPin
                ? "Pini kapınızın tam önüne sürükleyin, sonra aşağıdan onaylayın."
                : "Pini sürükleyerek konumu düzeltebilirsiniz."
          }
          onChange={handlePinChange}
        />
        <FieldError id={MAP_ID} message={missingByTarget.get(MAP_ID)} />
        </div>

        {lookupError ? (
          <p className="text-base text-muted-foreground" role="status">
            {lookupError}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <label htmlFor="af-search" className={labelClass}>
            veya adres arayın
          </label>
          <AddressAutocomplete
            id="af-search"
            onSelect={applySuggestion}
            placeholder="Mahalle, cadde veya sokak adı"
            disabled={saving}
          />
        </div>

        {/* A big "yes" button instead of the old small checkbox: our older
            customers missed the box, and "Evet, evim burası" says what the
            confirmation means. Moving the pin un-confirms it (handlePinChange). */}
        {needsPin && hasPin ? (
          confirmed ? (
            locationRefusal !== null ? null : (
              <p className="flex items-start gap-3 rounded-2xl border-2 border-primary bg-(--shop-green-soft) px-4 py-3 text-base leading-relaxed font-semibold text-foreground">
                <CheckCircle2Icon className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
                <span>
                  Konum onaylandı. Kurye bu noktaya gelecek. Yanlışsa pini haritada
                  sürükleyin.
                </span>
              </p>
            )
          ) : (
            <div className="flex flex-col gap-2">
              <ShopButton
                id={CONFIRM_ID}
                size="lg"
                block
                onClick={() => setConfirmed(true)}
                disabled={saving}
                {...invalid(CONFIRM_ID)}
              >
                <CheckCircle2Icon className="size-6" aria-hidden />
                Evet, evim burası
              </ShopButton>
              <FieldError id={CONFIRM_ID} message={missingByTarget.get(CONFIRM_ID)} />
            </div>
          )
        ) : null}

        {needsPin && !hasPin ? (
          <p className="flex items-start gap-3 rounded-2xl bg-muted p-4 text-base leading-relaxed text-foreground">
            <MapPinIcon className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden />
            <span>
              {`${DELIVERY_PROVINCE} içi teslimat için konumunuzu haritadan seçip onaylayın.`}
            </span>
          </p>
        ) : null}

        {needsPin && helpHref ? (
          <p className="text-base leading-relaxed text-foreground">
            Konumunuzu haritada bulamıyor musunuz?{" "}
            <a
              href={helpHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold underline underline-offset-4"
            >
              WhatsApp&apos;tan yazın
            </a>
            , siparişinizi birlikte alalım.
          </p>
        ) : null}
      </div>
    </AddressMapsProvider>
  );

  // The map comes after the fields in every mode: typing (or pasting) the
  // address is what our older customers know, and the pin is placed for them
  // from it — the map is where they check it. Out of the province: none.
  const mapSection = !showMap ? null : (
    <div className="flex flex-col gap-3 border-t border-border pt-5">
      <p className={labelClass}>
        {needsPin
          ? "Son adım: haritada kapınızı kontrol edip onaylayın"
          : `${DELIVERY_PROVINCE} içindeyseniz haritada kapınızı işaretleyin (isteğe bağlı) — siparişinizi kendi ekibimiz getirebilir`}
      </p>
      {mapBlock}
    </div>
  );

  return (
    // `shop-address`: the hook theme.css uses to bring the map's hint and the
    // address search box (shared components, also used by the admin) up to
    // the shop's sizes without editing those files.
    <div
      className="shop-address flex flex-col gap-5 rounded-3xl border border-border bg-card p-4 sm:p-5"
      onFocusCapture={(e) => closePickerOnFocusElsewhere(e.target)}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="af-paste" className={labelClass}>
          Açık adresinizi buraya yazın veya yapıştırın
        </label>
        <ShopTextarea
          id="af-paste"
          rows={3}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          // The default paste still lands in the box; the fields fill at once.
          onPaste={(e) => applyPasted(e.clipboardData.getData("text"))}
          onBlur={() => applyPasted(pasteText)}
          placeholder="Örnek: Fırat Mah. 19. Sk. No:39 D:3 Battalgazi/Malatya"
          disabled={saving}
        />
        {pasteText.trim() !== "" ? (
          <ShopButton variant="secondary" onClick={() => applyPasted(pasteText)} disabled={saving}>
            Kutucuklara yerleştir
          </ShopButton>
        ) : null}
        {pasteNote ? (
          <p
            role="status"
            className={
              pasteNote.ok
                ? "rounded-2xl bg-(--shop-green-soft) p-3 text-base font-semibold text-foreground"
                : "rounded-2xl bg-(--shop-apricot-soft) p-3 text-base font-semibold text-foreground"
            }
          >
            {pasteNote.text}
          </p>
        ) : null}
        {placeChoices?.anchor === "paste" ? placeChoicesPanel() : null}
      </div>

      <p className="text-base text-muted-foreground">
        <span className="font-bold text-destructive">*</span> işaretli kutucuklar
        zorunludur.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {/* An address book name means nothing to a guest, who has no book. */}
        {onCollect ? null : (
          <Field label="Adres adı (ör. Ev, İş)" htmlFor="af-label">
            <ShopInput
              id="af-label"
              value={fields.label}
              onChange={(e) => set({ label: e.target.value })}
              placeholder="Ev"
              disabled={saving}
            />
          </Field>
        )}
        {/* İl → İlçe → Mahalle: tapping a field opens its list under it; a
            pick opens the next one. The fields stay typeable — typing
            narrows the list, and a name the list lacks is kept as written. */}
        <div data-picker="city" className="min-w-0">
          <Field required label="İl" htmlFor="af-city" error={missingByTarget.get("af-city")}>
            <ShopInput
              id="af-city"
              {...invalid("af-city")}
              value={fields.city}
              onFocus={() => openPicker("city")}
              onClick={() => openPicker("city")}
              onChange={(e) => typeInPicker("city", { city: e.target.value })}
              autoComplete="address-level1"
              readOnly={cityLocked}
              required
              disabled={saving}
            />
          </Field>
        </div>
        {picker === "city" ? (
          <div data-picker="city" className="sm:col-span-2">
            {pickerPanel("city")}
          </div>
        ) : null}
        <div data-picker="district" className="min-w-0">
          <Field required label="İlçe" htmlFor="af-district" error={missingByTarget.get("af-district")}>
            <ShopInput
              id="af-district"
              {...invalid("af-district")}
              value={fields.district}
              onFocus={() => openPicker("district")}
              onClick={() => openPicker("district")}
              onChange={(e) => typeInPicker("district", { district: e.target.value })}
              autoComplete="address-level2"
              required
              disabled={saving}
            />
          </Field>
        </div>
        {picker === "district" ? (
          <div data-picker="district" className="sm:col-span-2">
            {pickerPanel("district")}
          </div>
        ) : null}
        <div data-picker="neighborhood" className="min-w-0">
          <Field required label="Mahalle" htmlFor="af-neighborhood" error={missingByTarget.get("af-neighborhood")}>
            <ShopInput
              id="af-neighborhood"
              {...invalid("af-neighborhood")}
              onBlur={(e) => {
                touch("af-neighborhood");
                // A tap on its own list is not "leaving the field".
                const next = e.relatedTarget;
                const toOwnList =
                  next instanceof HTMLElement &&
                  next.closest<HTMLElement>("[data-picker]")?.dataset.picker === "neighborhood";
                if (!toOwnList) lookUpNeighborhoodField();
              }}
              value={fields.neighborhood}
              onFocus={() => openPicker("neighborhood")}
              onClick={() => openPicker("neighborhood")}
              onChange={(e) => typeInPicker("neighborhood", { neighborhood: e.target.value })}
              required
              disabled={saving}
            />
          </Field>
        </div>
        {picker === "neighborhood" ? (
          <div data-picker="neighborhood" className="sm:col-span-2">
            {pickerPanel("neighborhood")}
          </div>
        ) : null}
        {placeChoices?.anchor === "neighborhood" ? (
          <div className="sm:col-span-2">{placeChoicesPanel()}</div>
        ) : null}
        <Field
          required={doorRequired}
          label={doorRequired ? "Cadde / Sokak" : "Cadde / Sokak (opsiyonel)"}
          htmlFor="af-street"
          error={missingByTarget.get("af-street")}
        >
          <ShopInput
            id="af-street"
            {...invalid("af-street")}
            value={fields.street}
            onChange={(e) => set({ street: e.target.value })}
            autoComplete="address-line1"
            required={doorRequired}
            disabled={saving}
          />
        </Field>
        <Field required={doorRequired} label={doorRequired ? "Bina no" : "Bina no (opsiyonel)"} htmlFor="af-building" error={missingByTarget.get("af-building")}>
          <ShopInput
            id="af-building"
            {...invalid("af-building")}
            value={fields.building_no}
            onChange={(e) => set({ building_no: e.target.value })}
            required={doorRequired}
            disabled={saving}
          />
        </Field>
        <Field required={doorRequired && !detached} label={doorRequired ? "Daire no" : "Daire no (opsiyonel)"} htmlFor="af-apartment" error={missingByTarget.get("af-apartment")}>
          <div className="flex flex-col gap-2">
            <ShopInput
              id="af-apartment"
              {...invalid("af-apartment")}
              value={detached ? "" : fields.apartment_no}
              onChange={(e) => set({ apartment_no: e.target.value })}
              required={doorRequired && !detached}
              disabled={saving || detached}
              placeholder={detached ? DETACHED_HOUSE_APARTMENT_NO : ""}
            />
            {/* A detached house genuinely has no flat number. Recording that
                explicitly beats leaving the field blank, which would make the
                stop show a red "Daire" warning on every route forever. */}
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-foreground">
              <Checkbox
                checked={detached}
                onCheckedChange={setDetached}
                className={checkboxClass}
                disabled={saving}
              />
              Müstakil ev — daire numarası yok
            </label>
          </div>
        </Field>
        {/* Optional, and a courier finds the door without it — one less box
            for a guest to wonder about. */}
        {onCollect ? null : (
          <Field label="Posta kodu (opsiyonel)" htmlFor="af-postal">
            <ShopInput
              id="af-postal"
              value={fields.postal_code}
              onChange={(e) => set({ postal_code: e.target.value })}
              autoComplete="postal-code"
              inputMode="numeric"
              disabled={saving}
            />
          </Field>
        )}
        <Field label="Adres tarifi (opsiyonel)" htmlFor="af-desc">
          <ShopInput
            id="af-desc"
            value={fields.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="Kapı kodu, kat, bina rengi vb."
            disabled={saving}
          />
        </Field>
      </div>

      {mapSection}

      {error ? (
        <p
          className="rounded-2xl border border-destructive/40 bg-(--shop-red-soft) p-4 text-base font-semibold text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {locationRefusal !== null ? (
        <p
          id={CHECKOUT_TARGETS.addressError}
          className="flex items-start gap-3 rounded-2xl border-2 border-destructive/40 bg-(--shop-red-soft) px-4 py-3 text-base leading-relaxed font-semibold text-destructive"
          role="alert"
        >
          <MapPinOffIcon className="mt-0.5 size-6 shrink-0" aria-hidden />
          <span>
            {locationRefusal}
            {needsPin && hasPin ? " Konum yanlışsa pini haritada sürükleyin." : null}
          </span>
        </p>
      ) : null}

      {/* Collect mode has no button: the address is handed up as it is typed
          (see `onCollect`). */}
      {onCollect ? null : (
        <div className="flex flex-col gap-3 sm:flex-row">
          <ShopButton size="lg" onClick={submit} disabled={saving}>
            {saving ? "Kaydediliyor…" : "Adresi kaydet"}
          </ShopButton>
          {onCancel ? (
            <ShopButton size="lg" variant="quiet" onClick={onCancel} disabled={saving}>
              Vazgeç
            </ShopButton>
          ) : null}
        </div>
      )}

      {needsPin && hasPin && !confirmed ? (
        <p className="rounded-2xl bg-(--shop-apricot-soft) p-4 text-base font-semibold text-foreground">
          {onCollect
            ? "Devam etmek için haritadaki konumu onaylayın."
            : "Kaydetmek için haritadaki konumu onaylayın."}
        </p>
      ) : null}
    </div>
  );
}

/** Same label and checkbox treatment as the rest of the checkout
 *  (checkout-form.tsx): dark bold labels, 28px boxes. */
const labelClass = "text-base font-bold text-foreground";
const checkboxClass =
  "mt-0.5 size-7 rounded-md border-2 border-(--shop-field-border) [&_svg]:size-5";

function Field({
  label,
  htmlFor,
  required = false,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  /** Red star after the label; the legend above the fields explains it. */
  required?: boolean;
  /** Shown under the control, in red, when the field is missing. */
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={htmlFor} className={labelClass}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden>
            {" "}*
          </span>
        ) : null}
      </label>
      {children}
      <FieldError id={htmlFor} message={error} />
    </div>
  );
}

/** The sentence under a missing field; `id` matches the control's
 *  `aria-describedby`. */
function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={`${id}-error`} className="text-base font-semibold text-destructive">
      {message}
    </p>
  );
}
