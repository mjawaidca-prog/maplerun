import { Document, Page, Text, View, StyleSheet, Svg, Rect, Polygon, Line } from "@react-pdf/renderer";
import { formatT4Deadline } from "@/lib/filings/t4-deadline";

export type T4SummaryPdfData = {
  year: number; employerAccount: string; employerName: string; employerAddress?: string[];
  totalSlips: number; box14: number; box20?: number; box52?: number;
  box16: number; box16A: number; box27: number; box27A: number;
  box18: number; box19: number; box22: number;
  line80: number; line82: number; line84: number; line86: number;
  contactName?: string; contactPhone?: string;
  /** Year-correct filing deadline, e.g. "Mar 2, 2026" for the 2025 return. */
  deadline: string;
};

/**
 * Map the SAME report object that feeds the on-screen T4 Summary totals
 * card (getT4Report: totals + summary lines) into PDF data. Employer
 * CPP/CPP2/EI are summed from the same per-slip employer amounts the
 * T4 XML summary uses (computeT4Summary over slips carrying
 * employerCpp/employerCpp2/employerEi) — no second calculation path.
 * Box 20/52 are not tracked anywhere in the report/XML inputs (XML
 * omits them when zero), so they print blank, as on the standard form.
 * No SIN is accepted or printed: boxes 74/75 stay blank.
 */
export function buildT4SummaryPdfData(report: {
  year: number; companyName: string; businessNumber: string | null;
  totals: { box14: number; box16: number; box16A: number; box18: number; box22: number };
  summary: { totalSlips: number; line80: number; line82: number; line84Overpayment: number; balanceDue: number };
  slips: { employerCpp: number; employerCpp2: number; employerEi: number }[];
}, contactName?: string): T4SummaryPdfData {
  const sum = (f: (s: (typeof report.slips)[number]) => number) =>
    Math.round(report.slips.reduce((a, s) => a + f(s), 0) * 100) / 100;
  return {
    year: report.year,
    employerAccount: (report.businessNumber ?? "").replace(/[\s-]/g, "").toUpperCase(),
    employerName: report.companyName,
    // Company has no stored address/phone fields — name only, rest blank.
    totalSlips: report.summary.totalSlips,
    box14: report.totals.box14,
    box16: report.totals.box16, box16A: report.totals.box16A,
    box27: sum((s) => s.employerCpp), box27A: sum((s) => s.employerCpp2),
    box18: report.totals.box18, box19: sum((s) => s.employerEi),
    box22: report.totals.box22,
    line80: report.summary.line80, line82: report.summary.line82,
    line84: report.summary.line84Overpayment, line86: report.summary.balanceDue,
    contactName: contactName ?? "",
    deadline: formatT4Deadline(report.year),
  };
}
const m=(n?:number)=>n===undefined?"":n.toLocaleString("en-CA",{minimumFractionDigits:2,maximumFractionDigits:2});
const s=StyleSheet.create({
 page:{fontFamily:"Helvetica",fontSize:7,color:"#000",padding:0,width:612,height:792},
 abs:{position:"absolute"},
 box:{borderWidth:0.9,borderColor:"#000"},
 num:{borderWidth:0.9,borderColor:"#000",textAlign:"center",fontSize:8,paddingTop:2},
 lab:{fontSize:6.2,textAlign:"center",lineHeight:1.15},
 val:{fontFamily:"Courier",fontSize:9,textAlign:"right",paddingRight:3,paddingTop:2},
});
function Flag(){return(<Svg width={34} height={17} viewBox="0 0 26 13"><Rect x={0} y={0} width={6.5} height={13} fill="#D80621"/><Rect x={6.5} y={0} width={13} height={13} fill="#fff"/><Rect x={19.5} y={0} width={6.5} height={13} fill="#D80621"/><Polygon points="13,1.2 13.6,3 14.6,2.1 14.4,3.6 15.8,3 15.4,4.7 16.8,4.5 15.8,6.1 17,6.5 15.6,7.4 16.2,8.9 14.6,8.3 14.2,10 13.4,8.9 13.4,11.8 12.6,11.8 12.6,8.9 11.8,10 11.4,8.3 9.8,8.9 10.4,7.4 9,6.5 10.2,6.1 9.2,4.5 10.6,4.7 10.2,3 11.6,3.6 11.4,2.1 12.4,3" fill="#D80621"/></Svg>)}
/** Amount row: label above, [num][dollars|cents] — standard T4 SUM field. */
function Amt({x,y,w,n,label,value}:{x:number;y:number;w:number;n:string;label:string;value?:number}){
 const v=m(value);const [d,c]=v.includes(".")?v.split("."):["",""];
 return(<View style={[s.abs,{left:x,top:y,width:w}]}>
  <Text style={[s.lab,{height:15}]}>{label}</Text>
  <View style={{flexDirection:"row",height:17}}>
   <Text style={[s.num,{width:22}]}>{n}</Text>
   <View style={{flex:1,borderWidth:0.9,borderColor:"#000",flexDirection:"row"}}>
    <Text style={[s.val,{flex:1}]}>{d}</Text>
    <Text style={{width:"26%",borderLeftWidth:0.9,borderColor:"#000",fontFamily:"Courier",fontSize:9,textAlign:"center",paddingTop:2}}>{c}</Text>
   </View>
  </View></View>)}
function Small({x,y,n,label,w=34}:{x:number;y:number;n:string;label?:string;w?:number}){
 return(<View style={[s.abs,{left:x,top:y,width:w+22}]}>
  {label?<Text style={[s.lab,{height:13,fontSize:5.6}]}>{label}</Text>:null}
  <View style={{flexDirection:"row",height:16}}><Text style={[s.num,{width:22}]}>{n}</Text><View style={{width:w,borderWidth:0.9,borderColor:"#000"}}/></View></View>)}

export function T4SummaryPdf({data:d}:{data:T4SummaryPdfData}){
 const diff=Math.round((d.line82-d.line80)*100)/100;
 return(<Document title={`T4 Summary ${d.year}`}><Page size="LETTER" wrap={false} style={s.page}>
  <View style={{width:612,height:791}} />
  {/* Header */}
  <View style={[s.abs,{left:28,top:24}]}><Flag/></View>
  <Text style={[s.abs,{left:70,top:24,fontSize:7}]}>Canada Revenue{"\n"}Agency</Text>
  <Text style={[s.abs,{left:132,top:24,fontSize:7}]}>Agence du revenu{"\n"}du Canada</Text>
  <Text style={[s.abs,{left:70,top:52,fontSize:6,textAlign:"right",width:118}]}>For the year ending December 31,{"\n"}Pour l&apos;année se terminant le 31 décembre</Text>
  <Text style={[s.abs,{left:192,top:48,fontSize:20,fontWeight:"bold"}]}>20</Text>
  <Text style={[s.abs,{left:222,top:50,fontSize:15,fontFamily:"Courier",borderBottomWidth:1.2,borderColor:"#000",width:34,textAlign:"center"}]}>{String(d.year).slice(2)}</Text>
  <View style={[s.abs,s.box,{left:268,top:30,width:48,height:24}]}><Text style={{textAlign:"center",fontSize:11,paddingTop:4}}>0505</Text></View>
  <Text style={[s.abs,{left:330,top:22,fontSize:22,fontWeight:"bold"}]}>T4</Text>
  <Text style={[s.abs,{left:368,top:28,fontSize:9}]}>Summary{"\n"}Sommaire</Text>
  <Text style={[s.abs,{left:300,top:54,fontSize:11,fontWeight:"bold",width:190,textAlign:"center"}]}>Summary of Remuneration Paid{"\n"}Sommaire de la rémunération payée</Text>
  <Text style={[s.abs,{left:420,width:164,top:30,fontSize:8.5,fontWeight:"bold",textAlign:"right"}]}>Protected B when completed{"\n"}Protégé B une fois rempli</Text>

  {/* Top boxes */}
  <View style={[s.abs,s.box,{left:28,top:86,width:190,height:104,padding:7}]}>
   <Text style={{fontSize:8,lineHeight:1.35}}>You have to file your T4 information return on or before the last day of <Text style={{fontWeight:"bold"}}>February</Text>. See the information on page 2.</Text>
   <Text style={{fontSize:8,lineHeight:1.35,marginTop:8}}>Vous devez produire votre déclaration de renseignements T4 au plus tard le dernier jour de <Text style={{fontWeight:"bold"}}>février</Text>. Lisez les renseignements à la page 2.</Text>
   <Text style={{fontSize:8,lineHeight:1.35,marginTop:8}}>For {d.year}: file by <Text style={{fontWeight:"bold"}}>{d.deadline}</Text>.</Text>
  </View>
  <View style={[s.abs,s.box,{left:238,top:86,width:346,height:104,padding:7}]}>
   <Text style={{fontSize:6.2}}>Employer&apos;s account number (15 characters) – Numéro de compte de l&apos;employeur (15 caractères)</Text>
   <View style={[s.box,{height:19,marginTop:2,paddingLeft:5}]}><Text style={{fontFamily:"Courier",fontSize:10,paddingTop:3}}>{d.employerAccount}</Text></View>
   <Text style={{fontSize:6.2,marginTop:5}}>Name and address of employer – Nom et adresse de l&apos;employeur</Text>
   <Text style={{fontSize:10,marginTop:5}}>{d.employerName}</Text>
   {(d.employerAddress??[]).map(a=><Text key={a} style={{fontSize:8.5,marginTop:2}}>{a}</Text>)}
  </View>

  <View style={[s.abs,s.box,{left:28,top:206,width:190,height:212}]}/>
  <View style={[s.abs,s.box,{left:228,top:206,width:216,height:400}]}/>
  {/* Left column */}
  <View style={[s.abs,{left:36,top:222,width:178}]}>
   <Text style={[s.lab,{height:15}]}>{"Total number of T4 slips filed\nNombre total de feuillets T4 produits"}</Text>
   <View style={{flexDirection:"row",height:17}}><Text style={[s.num,{width:22}]}>88</Text>
   <View style={{flex:1,borderWidth:0.9,borderColor:"#000"}}><Text style={[s.val,{paddingRight:6}]}>{d.totalSlips}</Text></View></View>
  </View>
  <Amt x={36} y={272} w={178} n="14" label="Employment income – Revenus d'emploi" value={d.box14}/>
  <Amt x={36} y={316} w={178} n="20" label={"Registered pension plan (RPP) contributions\nCotisations à un régime de pension agréé (RPA)"} value={d.box20}/>
  <Amt x={36} y={372} w={178} n="52" label="Pension adjustment – Facteur d'équivalence" value={d.box52}/>

  {/* Centre column */}
  <Amt x={238} y={214} w={196} n="16" label={"Employees' CPP contributions\nCotisations des employés au RPC"} value={d.box16}/>
  <Amt x={238} y={252} w={196} n="16A" label={"Employee's second CPP contributions\nDeuxièmes cotisations de l'employé au RPC"} value={d.box16A}/>
  <Amt x={238} y={290} w={196} n="27" label={"Employer's CPP contributions\nCotisations de l'employeur au RPC"} value={d.box27}/>
  <Amt x={238} y={328} w={196} n="27A" label={"Employer's second CPP contributions\nDeuxièmes cotisations de l'employeur au RPC"} value={d.box27A}/>
  <Amt x={238} y={366} w={196} n="18" label="Employees' EI premiums – Cotisations des employés à l'AE" value={d.box18}/>
  <Amt x={238} y={398} w={196} n="19" label="Employer's EI premiums – Cotisations de l'employeur à l'AE" value={d.box19}/>
  <Amt x={238} y={430} w={196} n="22" label="Income tax deducted – Impôt sur le revenu retenu" value={d.box22}/>
  <Amt x={238} y={462} w={196} n="80" label={"Total deductions reported (16 + 16A + 27 + 27A + 18 + 19 + 22)\nTotal des retenues déclarées (16+ 16A+ 27+ 27A+ 18+ 19+ 22)"} value={d.line80}/>
  <Amt x={238} y={500} w={196} n="82" label="Minus: remittances – Moins : versements" value={d.line82}/>

  {/* Do-not-use area — blank, as on the standard form */}
  <View style={[s.abs,s.box,{left:452,top:206,width:132,height:400}]}>
   <Text style={{fontSize:8.5,fontWeight:"bold",textAlign:"center",marginTop:6}}>Do not use this area{"\n"}N&apos;inscrivez rien ici</Text>
   <Text style={[s.abs,{left:8,top:52,fontSize:5.6,textAlign:"center",width:70}]}>Last to current{"\n"}Précédente à courante</Text>
   <Text style={[s.abs,{left:92,top:52,fontSize:5.6,textAlign:"center"}]}>Other{"\n"}Autre</Text>
   <Small x={6} y={78} n="90" w={20}/><Text style={[s.abs,{left:54,top:80,fontSize:8}]}>1</Text>
   <View style={[s.abs,s.box,{left:66,top:78,width:20,height:16}]}/><Text style={[s.abs,{left:90,top:80,fontSize:8}]}>2</Text>
   <View style={[s.abs,s.box,{left:102,top:78,width:20,height:16}]}/><Text style={[s.abs,{left:108,top:64,fontSize:6}]}>3</Text>
   <Text style={[s.abs,{left:34,top:104,fontSize:5.6}]}>Pro forma</Text>
   <Small x={6} y={116} n="91" w={20}/><Text style={[s.abs,{left:54,top:118,fontSize:8}]}>1</Text>
   <View style={[s.abs,s.box,{left:66,top:116,width:20,height:16}]}/><Text style={[s.abs,{left:90,top:118,fontSize:8}]}>2</Text>
   <Text style={[s.abs,{left:62,top:142,fontSize:6}]}>Date</Text>
   <Small x={6} y={152} n="93" w={96}/>
   <Text style={[s.abs,{left:34,top:178,fontSize:5.6}]}>PD15-1</Text><Text style={[s.abs,{left:96,top:174,fontSize:5.6,textAlign:"center"}]}>POF{"\n"}PSF</Text>
   <Small x={6} y={190} n="94" w={20}/><Small x={72} y={190} n="96" w={20}/>
   <Text style={[s.abs,{left:30,top:214,fontSize:5.6,textAlign:"center"}]}>NLFP{"\n"}APPT</Text><Text style={[s.abs,{left:92,top:214,fontSize:5.6,textAlign:"center"}]}>NMEFP{"\n"}APPEO</Text>
   <Small x={6} y={232} n="97" w={20}/><Small x={72} y={232} n="98" w={20}/>
   <View style={{position:"absolute",left:0,top:300,width:132,borderTopWidth:0.9,borderColor:"#000",padding:4}}><Text style={{fontSize:6}}>Memo – Note</Text><View style={{height:22}}/></View>
   <View style={{position:"absolute",left:0,top:340,width:132,borderTopWidth:0.9,borderColor:"#000",padding:4}}><Text style={{fontSize:6}}>Prepared by – Établi par</Text></View>
  </View>
  <View style={[s.abs,{left:452,top:578,width:132,borderTopWidth:0.9,borderColor:"#000",padding:4}]}><Text style={{fontSize:6}}>Date</Text></View>

  {/* Difference */}
  <Text style={[s.abs,{left:238,top:540,width:86,fontSize:6.4,lineHeight:1.25}]}>Generally, we do not charge or refund a difference of $2 or less.</Text>
  <Text style={[s.abs,{left:348,top:540,width:86,fontSize:6.4,lineHeight:1.25,textAlign:"right"}]}>Généralement, une différence de 2 $ ou moins n&apos;est ni exigée ni remboursée.</Text>
  <View style={[s.abs,{left:238,top:532}]}><Svg width={196} height={62} viewBox="0 0 196 62">
   <Line x1={98} y1={0} x2={98} y2={34} stroke="#000" strokeWidth={0.9}/>
   <Polygon points="92,34 104,34 98,46" fill="#000"/>
  </Svg></View>
  <View style={[s.abs,s.box,{left:238,top:570,width:196,height:20,flexDirection:"row"}]}>
   <Text style={{flex:1,fontSize:7,paddingTop:5,paddingLeft:6}}>Difference – Différence</Text>
   <Text style={{fontFamily:"Courier",fontSize:9,paddingTop:4,paddingRight:4}}>{m(Math.abs(diff))}</Text>
  </View>
  <View style={[s.abs,{left:60,top:590}]}><Svg width={374} height={34} viewBox="0 0 374 34">
   <Line x1={276} y1={0} x2={276} y2={10} stroke="#000" strokeWidth={0.9}/>
   <Line x1={76} y1={10} x2={296} y2={10} stroke="#000" strokeWidth={0.9}/>
   <Line x1={76} y1={10} x2={76} y2={22} stroke="#000" strokeWidth={0.9}/>
   <Polygon points="70,22 82,22 76,32" fill="#000"/>
   <Line x1={296} y1={10} x2={296} y2={22} stroke="#000" strokeWidth={0.9}/>
   <Polygon points="290,22 302,22 296,32" fill="#000"/>
  </Svg></View>
  <Amt x={36} y={620} w={178} n="84" label="Overpayment – Paiement en trop" value={d.line84>0?d.line84:undefined}/>
  <Amt x={238} y={620} w={178} n="86" label="Balance due – Solde dû" value={d.line86>0?d.line86:undefined}/>
  <Text style={[s.abs,{left:452,top:628,fontSize:6}]}>Internal use only – Pour usage interne</Text>
  <View style={[s.abs,s.box,{left:452,top:640,width:132,height:17}]}/>

  {/* Proprietor SINs (blank) + contact */}
  <View style={[s.abs,s.box,{left:28,top:658,width:556,height:60}]}>
   <Text style={[s.abs,{left:8,top:6,fontSize:6.2,width:210}]}>Canadian-controlled private corporations or unincorporated employers{"\n"}Sociétés privées sous contrôle canadien ou employeurs non constitués</Text>
   <Text style={[s.abs,{left:286,top:2,fontSize:6}]}>SIN of the proprietor(s) or principal owner(s) – NAS du ou des propriétaires</Text>
   <Small x={232} y={11} n="74" w={104}/><Small x={404} y={11} n="75" w={104}/>
   <Text style={[s.abs,{left:8,top:29,fontSize:5.4,textAlign:"center",width:210}]}>Person to contact about this return{"\n"}Personne avec qui communiquer au sujet de cette déclaration</Text>
  </View>
  {/* Contact row overlaps box bottom like standard: 76 | 78 area+phone+ext */}
  <View style={[s.abs,{left:36,top:700,width:250}]}>
   <View style={{flexDirection:"row",height:18}}><Text style={[s.num,{width:22}]}>76</Text>
   <View style={{flex:1,borderWidth:0.9,borderColor:"#000",paddingLeft:5}}><Text style={{fontSize:9,paddingTop:3}}>{d.contactName??""}</Text></View></View>
  </View>
  <Text style={[s.abs,{left:314,top:687,fontSize:5.2,textAlign:"center",width:52}]}>Area code{"\n"}Indicatif régional</Text>
  <Text style={[s.abs,{left:392,top:687,fontSize:5.2,textAlign:"center",width:110}]}>Telephone number{"\n"}Numéro de téléphone</Text>
  <Text style={[s.abs,{left:528,top:687,fontSize:5.2,textAlign:"center",width:56}]}>Extension{"\n"}Poste</Text>
  <View style={[s.abs,{left:292,top:700,width:292}]}>
   <View style={{flexDirection:"row",height:18}}><Text style={[s.num,{width:22}]}>78</Text>
   <View style={{width:52,borderWidth:0.9,borderColor:"#000"}}><Text style={{fontFamily:"Courier",fontSize:9,textAlign:"center",paddingTop:3}}>{(d.contactPhone??"").replace(/\D/g,"").slice(0,3)}</Text></View>
   <View style={{flex:1,borderWidth:0.9,borderColor:"#000"}}><Text style={{fontFamily:"Courier",fontSize:9,textAlign:"center",paddingTop:3}}>{(d.contactPhone??"").replace(/\D/g,"").slice(3,10)}</Text></View>
   <View style={{width:56,borderWidth:0.9,borderColor:"#000"}}/></View>
  </View>

  {/* Certification — blank signature/date/position */}
  <View style={[s.abs,s.box,{left:28,top:720,width:556,height:50}]}>
   <Text style={{fontSize:7.5,fontWeight:"bold",textAlign:"center",borderBottomWidth:0.9,borderColor:"#000",paddingVertical:2}}>Certification – Attestation</Text>
   <Text style={{fontSize:6,textAlign:"center",marginTop:2}}>I certify that the information given on this T4 information return and on related slips is correct and complete.</Text>
   <Text style={{fontSize:6,textAlign:"center"}}>J&apos;atteste que les renseignements fournis dans cette déclaration de renseignements T4 et sur tous les feuillets connexes sont exacts et complets.</Text>
  </View>
  <View style={[s.abs,s.box,{left:44,top:750,width:104,height:11}]}/>
  <View style={[s.abs,s.box,{left:168,top:750,width:216,height:11}]}/>
  <View style={[s.abs,s.box,{left:430,top:750,width:138,height:11}]}/>
  <Text style={[s.abs,{left:44,top:762,fontSize:5,width:104,textAlign:"center"}]}>Date</Text>
  <Text style={[s.abs,{left:168,top:762,fontSize:5,width:216,textAlign:"center"}]}>Signature of authorized person – Signature d&apos;une personne autorisée</Text>
  <Text style={[s.abs,{left:430,top:762,fontSize:5,width:138,textAlign:"center"}]}>Position or office – Titre ou poste</Text>
  <Text style={[s.abs,{left:28,top:770,fontSize:5,lineHeight:1.1}]}>See the privacy notice at the bottom of next page.{"\n"}Consultez l&apos;avis de confidentialité au bas de la page suivante.{"\n"}T4 SUM (26)</Text>
  <Text style={[s.abs,{left:500,width:84,top:773,fontSize:14,fontWeight:"bold"}]}>Canada</Text>
 </Page></Document>)}
