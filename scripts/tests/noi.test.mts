import { formatNoiRefs, joinNoiList, splitNoiList } from "../../src/lib/inspectionNoi";
import { check, section } from "./harness";

section("NOI lists (a record can cover several NOIs)");
check("splits a comma list", splitNoiList("004, 005, 006"), ["004", "005", "006"]);
check("accepts the NOI- prefix", splitNoiList("NOI-004, NOI005"), ["004", "005"]);
check("accepts semicolons and stray spaces", splitNoiList(" 004 ;005 ,, "), ["004", "005"]);
check("empty and missing values give nothing", [splitNoiList(""), splitNoiList(null), splitNoiList(undefined)], [[], [], []]);
check("joins back with commas", joinNoiList(["005", "008", "011"]), "005, 008, 011");
check("formats for display", formatNoiRefs("005, 008"), "NOI-005, NOI-008");
check("a single NOI is unchanged by a round trip", joinNoiList(splitNoiList("044")), "044");
