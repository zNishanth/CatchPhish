import SwiftUI

@main
struct CatchPhishApp: App {
    @AppStorage("cp_lang") private var lang: String = "en"

    var body: some Scene {
        WindowGroup {
            SearchMenuView()
                .environment(\.locale, Locale(identifier: lang))
                .environment(\.layoutDirection, lang == "ur" ? .rightToLeft : .leftToRight)
        }
    }
}
