import { Document, Page, Text, View, StyleSheet, Svg, Rect, Polygon } from "@react-pdf/renderer";
import { t4EmployeeNameParts } from "../filings/t4-employee-name";

export type T4EmployeePdfData = {
  year: number;
  employerName: string;
  employeeFirstName: string;
  employeeLastName: string;
  employeeInitial?: string;
  employeeAddress: string[];
  sin: string;
  province: string;
  box14: number; box16: number; box16A: number; box18: number;
  box22: number; box24: number; box26: number; box28: string;
  box29?: number; box45: number; box55: number; box56: number;
};

const m = (n?: number) =>
  n === undefined ? "" : n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/*
 * Layout budget (LETTER portrait, 612x792pt): page padding leaves 548x768.
 * Each slip is header 50 + body 260 + other-info 50 + footer 10 = ~374;
 * two slips + dashed separator = ~763, inside one page with no flex
 * compression. Every section is flexShrink:0 — the previous fixed slip
 * height (338) was shorter than its content, so Yoga shrank rows and the
 * employer box overlapped Box 54, Box 28 landed on the CPP/QPP label, and
 * right-grid labels stacked onto the boxes below them.
 */
const s = StyleSheet.create({
  page: { paddingTop: 14, paddingBottom: 10, paddingLeft: 40, paddingRight: 24, fontFamily: "Helvetica", fontSize: 6.5, color: "#000" },
  slip: { flexDirection: "row", flexShrink: 0 },
  prot: { width: 16, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  protT: { transform: "rotate(-90deg)", fontSize: 9, fontWeight: "bold", width: 330, textAlign: "center" },
  main: { flex: 1 },
  row: { flexDirection: "row", flexShrink: 0 },
  lab: { fontSize: 5, lineHeight: 1.1, textAlign: "center" },
  num: { width: 19, flexShrink: 0, borderWidth: 0.8, borderColor: "#000", fontSize: 7.5, textAlign: "center", paddingTop: 3, height: 14.5 },
  amt: { flex: 1, borderWidth: 0.8, borderColor: "#000", height: 14.5, flexDirection: "row" },
  amtV: { flex: 1, textAlign: "right", fontSize: 8.5, fontFamily: "Courier", paddingRight: 3, paddingTop: 2 },
  cents: { width: "27%", borderLeftWidth: 0.8, borderColor: "#000", textAlign: "center", fontSize: 8.5, fontFamily: "Courier", paddingTop: 2 },
  box: { borderWidth: 0.9, borderColor: "#000", padding: 3 },
  dash: { borderTopWidth: 1, borderColor: "#000", borderStyle: "dashed", marginVertical: 7, flexShrink: 0 },
});

function Flag() {
  return (
    <Svg width={26} height={13} viewBox="0 0 26 13">
      <Rect x={0} y={0} width={6.5} height={13} fill="#D80621" />
      <Rect x={6.5} y={0} width={13} height={13} fill="#FFFFFF" />
      <Rect x={19.5} y={0} width={6.5} height={13} fill="#D80621" />
      <Polygon
        points="13.0,1.2 13.6,3.0 14.6,2.1 14.4,3.6 15.8,3.0 15.4,4.7 16.8,4.5 15.8,6.1 17.0,6.5 15.6,7.4 16.2,8.9 14.6,8.3 14.2,10.0 13.4,8.9 13.4,11.8 12.6,11.8 12.6,8.9 11.8,10.0 11.4,8.3 9.8,8.9 10.4,7.4 9.0,6.5 10.2,6.1 9.2,4.5 10.6,4.7 10.2,3.0 11.6,3.6 11.4,2.1 12.4,3.0"
        fill="#D80621"
      />
    </Svg>
  );
}

function Amt({ n, label, value }: { n: string; label: string; value?: string }) {
  const [d, c] = value && value.includes(".") ? value.split(".") : [value || "", ""];
  return (
    <View style={{ flex: 1, paddingLeft: 2, flexShrink: 0 }}>
      {/* Fixed 17.5pt label slot: longest bilingual labels wrap to 3 lines
          at 5pt (16.5pt), so no label can reach the box below it. */}
      <Text style={[s.lab, { height: 17.5 }]}>{label}</Text>
      <View style={s.row}>
        <Text style={s.num}>{n}</Text>
        <View style={s.amt}><Text style={s.amtV}>{d}</Text><Text style={s.cents}>{c}</Text></View>
      </View>
    </View>
  );
}

function Small({ n, label, value }: { n: string; label: string; value?: string }) {
  return (
    <View style={{ paddingHorizontal: 3, flexShrink: 0 }}>
      <Text style={[s.lab, { fontSize: 4.7 }]}>{label}</Text>
      <View style={[s.row, { justifyContent: "center" }]}>
        <Text style={s.num}>{n}</Text>
        <Text style={{ width: 30, borderWidth: 0.8, borderColor: "#000", height: 14.5, textAlign: "center", fontSize: 9, fontFamily: "Courier", paddingTop: 2 }}>{value || ""}</Text>
      </View>
    </View>
  );
}

function Slip({ d }: { d: T4EmployeePdfData }) {
  const ex = (k: string) => (d.box28.toUpperCase().includes(k) ? "X" : "");
  const name = t4EmployeeNameParts({ firstName: d.employeeFirstName, lastName: d.employeeLastName, initial: d.employeeInitial });
  const nameFont = name.lastName.length > 20 ? 7.5 : name.lastName.length > 14 ? 8.5 : 9.5;
  const right: [string, string, string?][] = [
    ["14", "Employment income\nRevenus d'emploi", m(d.box14)],
    ["22", "Income tax deducted\nImpôt sur le revenu retenu", m(d.box22)],
    ["16", "Employee's CPP contributions—see over\nCotisations de l'employé au RPC—voir au verso", m(d.box16)],
    ["17", "Employee's QPP contributions—see over\nCotisations de l'employé au RRQ—voir au verso", undefined],
    ["16A", "Employee's second CPP contributions—see over\nDeuxièmes cotisations de l'employé au RPC—voir au verso", m(d.box16A)],
    ["17A", "Employee's second QPP contributions—see over\nDeuxièmes cotisations de l'employé au RRQ—voir au verso", undefined],
    ["24", "EI insurable earnings\nGains assurables d'AE", m(d.box24)],
    ["26", "CPP/QPP pensionable earnings\nGains ouvrant droit à pension—RPC/RRQ", m(d.box26)],
    ["18", "Employee's EI premiums\nCotisations de l'employé à l'AE", m(d.box18)],
    ["44", "Union dues\nCotisations syndicales", undefined],
    ["20", "RPP contributions\nCotisations à un RPA", undefined],
    ["46", "Charitable donations\nDons de bienfaisance", undefined],
    ["52", "Pension adjustment\nFacteur d'équivalence", undefined],
    ["50", "RPP or DPSP registration number\nN° d'agrément d'un RPA ou d'un RPDB", undefined],
    ["55", "Employee's PPIP premiums—see over\nCotisations de l'employé au RPAP—voir au verso", d.box55 ? m(d.box55) : undefined],
    ["56", "PPIP insurable earnings\nGains assurables du RPAP", d.box56 ? m(d.box56) : undefined],
  ];
  return (
    <View style={s.slip}>
      <View style={s.prot}><Text style={s.protT}>Protected B when completed / Protégé B une fois rempli</Text></View>
      <View style={s.main}>
        {/* Header: employer | flag+CRA / Year | T4 title */}
        <View style={[s.row, { height: 50 }]}>
          <View style={[s.box, { width: 222, height: 50, flexShrink: 0 }]}>
            <Text style={{ fontSize: 6 }}>Employer&apos;s name – Nom de l&apos;employeur</Text>
            <Text style={{ fontSize: 10, marginTop: 9 }}>{d.employerName}</Text>
          </View>
          <View style={{ width: 76, flexShrink: 0, paddingLeft: 5 }}>
            <View style={s.row}>
              <Flag />
              <View style={{ paddingLeft: 3 }}>
                <Text style={{ fontSize: 6 }}>Canada Revenue</Text>
                <Text style={{ fontSize: 6 }}>Agency</Text>
              </View>
            </View>
            <Text style={{ fontSize: 5.5, marginTop: 1 }}>Agence du revenu du Canada</Text>
            <View style={[s.row, { marginTop: 3, alignItems: "center" }]}>
              <Text style={{ fontSize: 6, width: 24 }}>Year{"\n"}Année</Text>
              <Text style={{ flex: 1, borderWidth: 0.8, borderColor: "#000", height: 16, textAlign: "center", fontSize: 10, fontFamily: "Courier", paddingTop: 2 }}>{d.year}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: "bold", textAlign: "center", lineHeight: 1 }}>T4</Text>
            <Text style={{ fontSize: 9.5, fontWeight: "bold", textAlign: "center" }}>Statement of Remuneration Paid</Text>
            <Text style={{ fontSize: 8.5, fontWeight: "bold", textAlign: "center", borderBottomWidth: 1.4, borderColor: "#000", paddingBottom: 3 }}>État de la rémunération payée</Text>
          </View>
        </View>

        <View style={s.row}>
          {/* Left column: 54 / 12+28 / employee name+address */}
          <View style={{ width: 222, flexShrink: 0 }}>
            <View style={s.row}>
              <Text style={[s.num, { height: 28, paddingTop: 4 }]}>54</Text>
              <View style={[s.box, { flex: 1, height: 28 }]}>
                <Text style={{ fontSize: 5.8 }}>Employer&apos;s account number / Numéro de compte de l&apos;employeur</Text>
              </View>
            </View>
            <View style={[s.row, { marginTop: 7 }]}>
              <View style={{ width: 130, flexShrink: 0 }}>
                <Text style={s.lab}>Social insurance number{"\n"}Numéro d&apos;assurance sociale</Text>
                <View style={s.row}>
                  <Text style={s.num}>12</Text>
                  <Text style={{ flex: 1, borderWidth: 0.8, borderColor: "#000", height: 14.5, fontSize: 8.5, fontFamily: "Courier", textAlign: "center", paddingTop: 2 }}>{d.sin}</Text>
                </View>
              </View>
              <View style={{ flex: 1, paddingLeft: 4 }}>
                <Text style={{ fontSize: 6, fontWeight: "bold", textAlign: "center" }}>Exempt – Exemption</Text>
                <View style={[s.row, { justifyContent: "space-between" }]}>
                  {/* Box 28 number cell, aligned with the checkbox row and
                      clear of the CPP/QPP label above it. */}
                  <Text style={[s.num, { width: 17, marginTop: 9 }]}>28</Text>
                  {([["CPP/QPP", "RPC/RRQ", ex("CPP")], ["EI", "AE", ex("EI")], ["PPIP", "RPAP", ex("PPIP")]] as const).map(([a, b, v]) => (
                    <View key={a} style={{ width: 22, alignItems: "center" }}>
                      <Text style={{ fontSize: 5.3, height: 9 }}>{a}</Text>
                      <Text style={{ width: 16, height: 14.5, borderWidth: 0.8, borderColor: "#000", textAlign: "center", fontSize: 9 }}>{v}</Text>
                      <Text style={{ fontSize: 5.3 }}>{b}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
            <View style={[s.box, { height: 96, marginTop: 7 }]}>
              <Text style={{ fontSize: 7, fontWeight: "bold" }}>Employee&apos;s name and address – Nom et adresse de l&apos;employé</Text>
              <View style={[s.row, { marginTop: 5, marginLeft: 13, height: 15 }]}>
                <Text style={{ width: "54%", fontSize: 4.8, lineHeight: 1.1 }}>Last name (in capital letters) – Nom de famille (en lettres moulées)</Text>
                <Text style={{ width: "30%", fontSize: 4.8, lineHeight: 1.1 }}>First name – Prénom</Text>
                <Text style={{ width: "16%", fontSize: 4.8, lineHeight: 1.1 }}>Initial – Initiale</Text>
              </View>
              <View style={[s.row, { alignItems: "center" }]}>
                {/* Drawn arrow: "►" is not in Helvetica and rendered as a
                    clipped glyph overlapping the sub-labels. */}
                <Svg width={10} height={10} viewBox="0 0 10 10">
                  <Polygon points="0,1 10,5 0,9" fill="#000" />
                </Svg>
                <View style={[s.row, { flex: 1, marginLeft: 3, borderWidth: 1, borderColor: "#000", height: 17, paddingTop: 3, paddingLeft: 3 }]}>
                  <Text style={{ width: "54%", fontSize: nameFont }}>{name.lastName}</Text>
                  <Text style={{ width: "30%", fontSize: nameFont }}>{name.firstName}</Text>
                  <Text style={{ width: "16%", fontSize: nameFont }}>{name.initial}</Text>
                </View>
              </View>
              {d.employeeAddress.map((x) => (
                <Text key={x} style={{ fontSize: 8, marginLeft: 16, marginTop: 4 }}>{x}</Text>
              ))}
            </View>
          </View>

          {/* Centre column: 45 / 10 / 29 */}
          <View style={{ width: 76, flexShrink: 0, paddingTop: 2 }}>
            <Small n="45" label={"Employer-offered dental benefits\nPrestations dentaires offertes par l'employeur"} value={String(d.box45)} />
            <View style={{ height: 20 }} />
            <Small n="10" label={"Province of employment\nProvince d'emploi"} value={d.province} />
            <View style={{ height: 20 }} />
            <Small n="29" label={"Employment code\nCode d'emploi"} value={d.box29 ? String(d.box29) : ""} />
          </View>

          {/* Right grid: 8 rows x 2, exact standard order */}
          <View style={{ flex: 1 }}>
            {Array.from({ length: 8 }, (_, i) => (
              <View key={i} style={[s.row, { marginBottom: 0.5 }]}>
                <Amt n={right[2 * i][0]} label={right[2 * i][1]} value={right[2 * i][2]} />
                <Amt n={right[2 * i + 1][0]} label={right[2 * i + 1][1]} value={right[2 * i + 1][2]} />
              </View>
            ))}
          </View>
        </View>

        {/* Other information: 6 Box/Amount pairs */}
        <View style={[s.box, { marginTop: 4, height: 50 }]}>
          <View style={s.row}>
            <View style={{ width: 62, flexShrink: 0 }}>
              <Text style={{ fontSize: 6.5 }}>Other information (see over)</Text>
              <Text style={{ fontSize: 6.5, marginTop: 8 }}>Autres renseignements (voir au verso)</Text>
            </View>
            <View style={{ flex: 1 }}>
              {[0, 1].map((r) => (
                <View key={r} style={[s.row, { marginBottom: 3 }]}>
                  {[0, 1, 2].map((c) => (
                    <View key={c} style={[s.row, { flex: 1, paddingLeft: 4 }]}>
                      <View>
                        <Text style={s.lab}>Box – Case</Text>
                        <Text style={{ width: 28, height: 14.5, borderWidth: 0.8, borderColor: "#000" }}> </Text>
                      </View>
                      <View style={{ flex: 1, paddingLeft: 3 }}>
                        <Text style={s.lab}>Amount – Montant</Text>
                        <View style={s.amt}><Text style={s.amtV}> </Text><Text style={s.cents}> </Text></View>
                      </View>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        </View>
        <Text style={{ fontSize: 6, marginTop: 2 }}>T4 ({String(d.year).slice(2)})</Text>
      </View>
    </View>
  );
}

export function T4EmployeePdf({ data: d }: { data: T4EmployeePdfData }) {
  return (
    <Document title={`T4 ${d.year} employee copy`}>
      <Page size="LETTER" orientation="portrait" style={s.page}>
        <Slip d={d} />
        <View style={s.dash} />
        <Slip d={d} />
      </Page>
    </Document>
  );
}
