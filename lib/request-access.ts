import {allowsLocalDevelopmentAccess} from './auth';
import {authenticatedAdmin} from './host-manager';

/** Optional authentication is supported only for loopback development requests. */
export async function localOrAdministratorAccess(request:Request){
 return allowsLocalDevelopmentAccess(request)||await authenticatedAdmin();
}
