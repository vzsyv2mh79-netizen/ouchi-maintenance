import SwiftUI
import StoreKit
import OuchiCore

struct ReleaseTipPurchaseSection: View {
    @EnvironmentObject private var store: NativeStore
    @ObservedObject var purchases: PurchaseManager
    @State private var selected: Product?
    @State private var confirming = false
    private let tipIDs = StoreProductCatalogPolicy.tips
    private var tips: [Product] {
        tipIDs.compactMap { id in purchases.products.first { $0.id == id && $0.type == .consumable } }
    }
    private var available: Bool { store.releasePurchaseSalesAvailable(subscription: false) }
    var body: some View {
        Section("開発を応援する") {
            Text("任意の一回払いです。機能の追加特典はなく、サブスクや自動更新にはなりません。応援しなくても無料の機能は使えます。")
            if store.currentPurchaseEnvironment == .sandbox {
                Text("購入のテスト環境です。実際の請求はありません。")
            }
            if purchases.checkingTips {
                Text("前のチップの処理が終わるまでお待ちください。")
            } else if purchases.needsRetry && store.tipsOnlyConfigured {
                Text("再購入せずに、下の「未完了の取引を再確認」を押してください。")
            } else if store.busy && tips.isEmpty {
                Text("ストアの価格を確認しています。")
            } else if !available {
                Text("現在は応援を受け付けていません。通信と購入状況をご確認ください。")
            } else if tips.isEmpty {
                Text("ストアの価格を取得できていません。価格を確認するまで購入できません。")
            }
            ForEach(available ? tips : [], id: \.id) { product in
                Button("\(product.displayPrice)で応援する") { selected = product; confirming = true }
                    .disabled(store.busy || !available)
            }
            Button("ストアの価格を再取得") { Task { await store.loadReleasePurchaseProducts() } }
                .disabled(store.busy || !available)
        }
        .alert("開発を応援する", isPresented: $confirming) {
            if let product = selected {
                Button("\(product.displayPrice)の一回払いで応援する") {
                    selected = nil
                    Task { await store.purchaseReleaseProduct(product) }
                }.disabled(store.busy || !available)
            }
            Button("キャンセル", role: .cancel) { selected = nil }
        } message: {
            Text("任意の一回払いです。機能の追加特典はなく、自動更新もありません。Appleの購入画面で金額を確認してください。")
        }
        .onChange(of: store.accountBindingRevision) { _, _ in selected = nil; confirming = false }
        .onChange(of: available) { _, value in if !value { selected = nil; confirming = false } }
    }
}

