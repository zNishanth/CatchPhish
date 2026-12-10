import SwiftUI

struct ScanResponse: Codable {
    let risk_score: Int
    let verdict: String
}

struct SearchMenuView: View {
    @State private var query = ""
    @State private var score: Int? = nil
    @State private var verdict = ""
    @State private var isOffline = false
    @AppStorage("cp_backend") private var backendUrl = "https://127.0.0.1:8000"
    @AppStorage("cp_lang") private var lang = "en"

    var body: some View {
        TabView {
            NavigationStack {
                VStack(spacing: 16) {
                    TextField("Paste URL, domain, SMS, or call...", text: $query)
                        .textFieldStyle(.roundedBorder)
                    Button("Check") {
                        Task { await runScan() }
                    }
                    .buttonStyle(.borderedProminent)

                    if let s = score {
                        VStack(spacing: 6) {
                            Text("Risk Score: \(s)/100 (\(verdict))").font(.headline)
                            if isOffline {
                                Text("Offline check").font(.caption).foregroundColor(.orange)
                            }
                        }
                        .padding()
                        .background(Color(.secondarySystemBackground))
                        .cornerRadius(12)
                    }
                    Spacer()
                }
                .padding()
                .navigationTitle("CatchPhish")
            }
            .tabItem { Label("Search", systemImage: "magnifyingglass") }

            Form {
                Picker("Language", selection: $lang) {
                    ForEach(["en","hi","kn","ta","te","ml","bn","mr","es","fr","ru","ur"], id: \.self) { code in
                        Text(code.uppercased()).tag(code)
                    }
                }
                TextField("Backend URL", text: $backendUrl)
            }
            .tabItem { Label("Settings", systemImage: "gear") }
        }
    }

    func runScan() async {
        guard let url = URL(string: "\(backendUrl)/api/scan/") else { return }
        var req = URLRequest(url: url, timeoutInterval: 4.0)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["page_url": query, "context": "ios"])
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            let decoded = try JSONDecoder().decode(ScanResponse.self, from: data)
            score = decoded.risk_score
            verdict = decoded.verdict.uppercased()
            isOffline = false
        } catch {
            let s = query.lowercased().hasPrefix("http://") ? 45 : 15
            score = s
            verdict = s <= 39 ? "SAFE" : "SUSPICIOUS"
            isOffline = true
        }
    }
}
