import Foundation
import OuchiCore

@main struct StoreProductCatalogSmoke {
    static func main() throws {
        let monthly=StoreProductDescriptor(id:"ouchi.premium.monthly",kind:.autoRenewable,period:.month,periodValue:1,subscriptionGroupID:"synthetic-group")
        let annual=StoreProductDescriptor(id:"ouchi.premium.annual",kind:.autoRenewable,period:.year,periodValue:1,subscriptionGroupID:"synthetic-group")
        let tip=StoreProductDescriptor(id:"ouchi.tip.small",kind:.consumable)
        let valid=try StoreProductCatalogPolicy.eligibleProductIDs([monthly,annual,tip])
        precondition(valid==Set([monthly.id,annual.id,tip.id]))
        let wrongGroup=StoreProductDescriptor(id:annual.id,kind:.autoRenewable,period:.year,periodValue:1,subscriptionGroupID:"another-group")
        let wrongDuration=StoreProductDescriptor(id:annual.id,kind:.autoRenewable,period:.year,periodValue:2,subscriptionGroupID:"synthetic-group")
        let emptyGroup=StoreProductDescriptor(id:annual.id,kind:.autoRenewable,period:.year,periodValue:1,subscriptionGroupID:" ")
        let wrongKind=StoreProductDescriptor(id:annual.id,kind:.consumable)
        for invalid in [wrongGroup,wrongDuration,emptyGroup,wrongKind] {
            let accepted=try StoreProductCatalogPolicy.eligibleProductIDs([monthly,invalid,tip])
            precondition(accepted==[tip.id],"Invalid subscriptions must not hide independently valid optional tips")
        }
        let partial=try StoreProductCatalogPolicy.eligibleProductIDs([monthly,tip]);precondition(partial==[tip.id])
        let unknown=StoreProductDescriptor(id:"unapproved.product",kind:.consumable)
        let disguisedTip=StoreProductDescriptor(id:tip.id,kind:.autoRenewable,period:.month,periodValue:1,subscriptionGroupID:"synthetic-group")
        let rejected=try StoreProductCatalogPolicy.eligibleProductIDs([unknown,disguisedTip]);precondition(rejected.isEmpty)
        do { _ = try StoreProductCatalogPolicy.eligibleProductIDs([monthly,monthly,annual]);fatalError("Duplicate catalog identifier accepted") }
        catch { precondition(error as? CloudError == .malformedResponse) }
        let origin = "https://ouchi-maintenance.vercel.app"
        let terms = origin + "/terms", privacy = origin + "/privacy", support = origin + "/support"
        for incorrect in [terms, support, privacy + "?token=test", privacy + "#fragment",
                          "https://example.invalid/privacy", "https://other.example.com/privacy", origin + "/privacy/"] {
            precondition(PurchaseDisclosureLinks(reviewed: true, terms: terms, privacy: incorrect, support: support) == nil)
            precondition(PublicInformationLinks(publicReview: true, purchaseReview: false,
                terms: terms, privacy: incorrect, support: support).policies == nil)
        }
        let links = PurchaseDisclosureLinks(reviewed: true, terms: terms, privacy: privacy, support: support)
        precondition(links?.terms.absoluteString == terms && links?.privacy.absoluteString == privacy && links?.support.absoluteString == support)
        precondition(PurchaseDisclosureLinks(reviewed: false, terms: terms, privacy: privacy, support: support) == nil,
                     "Valid-looking destinations do not substitute for release review")
        for invalid in ["", "/privacy", "http://ouchi.invalid/privacy", "file:///tmp/privacy", "javascript:alert(1)", "https:///privacy", "https://user:secret@ouchi.invalid/privacy", " https://ouchi.invalid/privacy "] {
            precondition(PurchaseDisclosureLinks(reviewed: true, terms: invalid, privacy: privacy, support: support) == nil)
            precondition(PurchaseDisclosureLinks(reviewed: true, terms: terms, privacy: invalid, support: support) == nil)
            precondition(PurchaseDisclosureLinks(reviewed: true, terms: terms, privacy: privacy, support: invalid) == nil)
        }
        print("PASS: new purchase disclosure configuration requires reviewed destinations; missing, relative, insecure, credential-bearing and malformed destinations are refused. No public URLs were fetched; policy contents and availability remain unverified.")
        let publicSupport = "https://ouchi-maintenance.vercel.app/support"
        let draft = PublicInformationLinks(publicReview: false, purchaseReview: false, terms: terms, privacy: privacy, support: publicSupport)
        precondition(draft.policies == nil && draft.support?.absoluteString == publicSupport)
        for unsafe in ["https://ouchi.invalid/support", publicSupport + "?token=bad", "https://ouchi-maintenance.vercel.app.invalid/support", ""] {
            let unreviewed = PublicInformationLinks(publicReview: false, purchaseReview: false, terms: terms, privacy: privacy, support: unsafe)
            precondition(unreviewed.policies == nil && unreviewed.support == nil)
        }
        for pair in [(true,false),(false,true),(true,true)] {
            let publicLinks = PublicInformationLinks(publicReview: pair.0, purchaseReview: pair.1, terms: terms, privacy: privacy, support: support)
            precondition(publicLinks.policies == links && publicLinks.support == links?.support)
            let invalid = PublicInformationLinks(publicReview: pair.0, purchaseReview: pair.1, terms: "", privacy: privacy, support: publicSupport)
            precondition(invalid.policies == nil && invalid.support?.absoluteString == publicSupport)
        }
        print("PASS: public support independent from policy and purchase review. No partial or unreviewed policy links.")
        let retention = "合成テスト専用。正式な保存方針ではありません。"
        precondition(SubscriptionOfferDisclosure(reviewed: false, maximumBytes: 100, maximumFiles: 2, maximumFileBytes: 50, retention: retention) == nil)
        let invalidOffers: [(Int64, Int, Int64, String)] = [(0, 2, 50, retention), (100, 0, 50, retention), (100, 2, 0, retention), (100, 2, 101, retention), (-1, 2, 50, retention), (100, 2, 50, " \n "), (100, 2, 50, String(repeating: "x", count: 2001))]
        for values in invalidOffers {
            precondition(SubscriptionOfferDisclosure(reviewed: true, maximumBytes: values.0, maximumFiles: values.1, maximumFileBytes: values.2, retention: values.3) == nil)
        }
        let offer = SubscriptionOfferDisclosure(reviewed: true, maximumBytes: 100, maximumFiles: 2, maximumFileBytes: 50, retention: retention)
        precondition(offer?.maximumBytes == 100 && offer?.maximumFiles == 2 && offer?.maximumFileBytes == 50 && offer?.retention == retention)
        print("PASS: subscription disclosures require reviewed positive and consistent limits plus a finite nonempty retention explanation. Synthetic limits are not actual service capacity or a verified paid benefit.")
        print("PASS: synthetic store metadata offers same-group one-month/one-year plans; refuses missing/mismatched group, duration/type errors, unknown IDs and duplicate catalogs; optional consumable tips remain independent. No StoreKit price lookup, purchase, entitlement or actual App Store Connect configuration verified.")
    }
}
